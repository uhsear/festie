import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, ScrollView, Text, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchWrap, isApiClientError, mapErrorToUserMessage, markCaught } from '@festie/shared/services';
import { COPY, WRAP_STATE_COPY, signInTo } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { caughtDayLabel, festivalLoadState, formatTime, isWrapUnlocked, isWrapUpcoming, selectSetsToRate } from '@festie/shared/utils';
import { dayOfStart } from '@festie/shared/utils/calendarDays';
import type { WrapCaughtSet, WrapFestival } from '@festie/shared/types';
import EmptyState from '../components/EmptyState';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import LoadErrorState from '../components/LoadErrorState';
import Button from '../components/Button';
import AppPressable from '../components/AppPressable';
import { Skeleton } from '../components/Skeleton';
import RatingButtons from '../components/RatingButtons';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import { ArtistNameInline } from '../components/ArtistName';

const LOAD_ERROR_FALLBACK = 'Something went wrong loading your sets.';

type Loaded = { festival: WrapFestival; sets: WrapCaughtSet[] };

function metaLine(set: WrapCaughtSet, festival: WrapFestival): string {
  const day = set.dayIndex === null ? undefined : festival.days[set.dayIndex];
  const dayLabel = set.dayIndex === null ? null : caughtDayLabel(day && dayOfStart(day, set.startTime), set.dayIndex);
  return [set.stageName, dayLabel, set.startTime ? formatTime(set.startTime) : null].filter(Boolean).join(' · ');
}

/**
 * "Rate your night" — the picked and added sets that have ended and are not rated yet,
 * one at a time. The list is frozen on first load so rated sets do not vanish
 * from under the user mid-flow. The flow is keyed by festival, so a new festival starts from clean state.
 */
export default function RateScreen() {
  const { festival: festivalParam } = useLocalSearchParams<{ festival?: string }>();
  const currentFestivalId = useFestivalDataStore((s) => s.currentFestival?.id);
  const festivalId = festivalParam || currentFestivalId;
  return <RateFlow key={festivalId ?? 'none'} festivalId={festivalId} />;
}

function RateFlow({ festivalId }: { festivalId: string | undefined }) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const archived = useFestivalArchivedById(festivalId);

  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState(LOAD_ERROR_FALLBACK);
  const [notFound, setNotFound] = useState(false);
  const [reload, setReload] = useState(0);
  const [index, setIndex] = useState(0);
  // Per set, so Back to a set already marked or rated shows what was saved.
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [ratedIds, setRatedIds] = useState<Record<string, number>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const artistRef = useRef<HostInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const userId = useAuthStore((s) => s.user?.id);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);

  useEffect(() => {
    if (!festivalId || !userId) return;
    let cancelled = false;
    fetchWrap(festivalId)
      .then((res) => {
        if (cancelled) return;
        const sets = selectSetsToRate([...res.planned, ...(res.caughtExtra ?? [])], res.festival);
        setData({ festival: res.festival, sets });
        setSeen(Object.fromEntries(sets.filter((s) => s.caught).map((s) => [s.setId, true])));
        setError(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setNotFound(isApiClientError(e) && e.status === 404);
        setErrorMessage(isApiClientError(e) ? mapErrorToUserMessage(e, LOAD_ERROR_FALLBACK) : LOAD_ERROR_FALLBACK);
        setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [festivalId, userId, reload]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Clearing the pending auto-advance keeps a quick Skip or Missed it from advancing twice.
  const advance = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setIndex((i) => i + 1);
  }, []);
  const back = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setIndex((i) => Math.max(i - 1, 0));
  }, []);
  // A tap on the rating buttons may clear the rating, and then the pending advance must not fire; a new rating schedules it again.
  const cancelPendingAdvance = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const next = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(advance, reduceMotion ? 0 : 300);
  }, [advance, reduceMotion]);

  // The rating buttons the user just pressed unmount on advance, so move screen-reader focus to the new artist.
  useEffect(() => {
    // The scroll offset of the last set would hide this set's name at large text sizes.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    if (index === 0) return;
    const node = findNodeHandle(artistRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [index]);

  // The artist heading unmounts when the queue ends, so say the outcome instead of dropping screen-reader focus.
  const finished = !!data && index >= data.sets.length && data.sets.length > 0;
  const ratedCount = data ? data.sets.filter((q) => ratedIds[q.setId]).length : 0;
  const doneTitle = ratedCount === 0 ? "That's everything for now" : ratedCount === data?.sets.length ? 'All rated' : `Nice work, ${ratedCount} rated`;
  useEffect(() => {
    if (finished) AccessibilityInfo.announceForAccessibility(doneTitle);
  }, [finished, doneTitle]);

  const mark = useCallback(
    (setId: string, caught: boolean) => {
      if (!userId) return;
      markCaught(setId, caught, userId).catch(() => {
        haptics.warning();
        useUIStore.getState().showToast("Couldn't save that. Try again.", { kind: 'error' });
      });
    },
    [userId, haptics],
  );

  const header = <Stack.Screen options={{ title: 'Rate your night', headerShown: true }} />;

  const loadingView = (
    <View style={styles.screen}>
      {header}
      <View
        style={[styles.content, styles.column]}
        accessible accessibilityState={{ busy: true }} accessibilityRole="progressbar"
        accessibilityLabel="Loading your sets"
      >
        <Skeleton height={16} width="40%" />
        <Skeleton height={36} />
        <Skeleton height={16} width="60%" />
        <Skeleton height={56} />
      </View>
    </View>
  );

  // Under the empty states the link is the last item, so it clears the gesture bar; the rating card's own padding does that.
  const fullListLink = (clearBottomInset: boolean) =>
    festivalId ? (
      <AppPressable
        onPress={() => router.push({ pathname: '/caught', params: { festival: festivalId } })}
        style={[styles.fullList, clearBottomInset && { paddingBottom: insets.bottom + t.spacing[2] }]}
        accessibilityRole="link"
        accessibilityLabel="See the full list"
      >
        <Text style={styles.fullListText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          See the full list
        </Text>
      </AppPressable>
    ) : null;

  if (!userId) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          icon="musical-notes-outline"
          title={COPY.auth.signInRequired}
          message={signInTo('rate your sets')}
          action={{ label: COPY.auth.signIn, onPress: () => router.push('/(auth)/login') }}
        />
      </View>
    );
  }

  if (!festivalId) {
    const loadState = festivalLoadState({ currentFestival, festivals, isLoading: festivalsLoading, error: festivalsError, festivalsLoaded });
    if (loadState === 'loading') return loadingView;
    if (loadState === 'error') {
      return (
        <View style={styles.screen}>
          {header}
          <LoadErrorState
            title={COPY.festivalLoad.errorTitle}
            message={festivalsError ?? COPY.festivalLoad.errorBody}
            action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
          />
        </View>
      );
    }
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          icon="musical-notes-outline"
          title="Nothing to rate right now"
          message="Sets you picked show up here after they end."
          action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
      </View>
    );
  }

  if (archived) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          icon="archive-outline"
          title="This festival is archived"
          message="Ratings are closed."
          action={{ label: COPY.wrap.open, onPress: () => router.replace({ pathname: '/wrap', params: { festival: festivalId } }) }}
        />
        {fullListLink(true)}
      </View>
    );
  }

  if (error && !data && notFound) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          illustration="notFound"
          title={WRAP_STATE_COPY.notFound.title}
          message={WRAP_STATE_COPY.notFound.description}
        />
      </View>
    );
  }

  if (error && !data) {
    return (
      <View style={styles.screen}>
        {header}
        <LoadErrorState
          title="Couldn't load your sets"
          message={errorMessage}
          action={{
            label: 'Try again',
            onPress: () => {
              setError(false);
              setReload((n) => n + 1);
            },
          }}
        />
      </View>
    );
  }

  if (!data || archived === undefined) return loadingView;

  if (isWrapUpcoming(data.festival)) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          icon="musical-notes-outline"
          title={WRAP_STATE_COPY.notStarted.title}
          message={WRAP_STATE_COPY.notStarted.description}
        />
      </View>
    );
  }

  if (data.sets.length === 0) {
    const over = isWrapUnlocked(data.festival);
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          icon="musical-notes-outline"
          title={over ? `Nothing to rate at ${data.festival.name}` : `Nothing to rate at ${data.festival.name} yet`}
          message={over ? 'Add the sets you saw.' : 'Sets you picked show up here after they end.'}
        />
        {fullListLink(true)}
      </View>
    );
  }

  if (index >= data.sets.length) {
    const unlocked = isWrapUnlocked(data.festival);
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          illustration="done"
          title={doneTitle}
          message={ratedCount > 0 ? `Thanks. Your ratings go into your ${COPY.wrap.name}.` : 'Rate any set from the full list whenever you like.'}
          action={{
            label: unlocked ? COPY.wrap.open : 'Back to picks',
            onPress: () =>
              unlocked
                ? router.replace({ pathname: '/wrap', params: { festival: festivalId } })
                : router.replace('/(tabs)/picks'),
          }}
        />
        {fullListLink(true)}
      </View>
    );
  }

  const set = data.sets[index]!;
  const meta = metaLine(set, data.festival);
  return (
    <ScrollView ref={scrollRef} style={styles.screen} contentContainerStyle={[styles.content, styles.column, { paddingBottom: insets.bottom + t.spacing[4] }]}
      keyboardShouldPersistTaps="handled">
      {header}
      <Text style={styles.progress} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {`${data.festival.name} · ${index + 1} of ${data.sets.length}`}
      </Text>
      <View
        style={styles.rail}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Rating progress"
        accessibilityValue={{ min: 1, max: data.sets.length, now: index + 1, text: `${index + 1} of ${data.sets.length}` }}
      >
        <View style={[styles.railFill, { width: `${((index + 1) / data.sets.length) * 100}%` }]} />
      </View>
      <Text ref={artistRef} style={styles.artist} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
        <ArtistNameInline name={set.artist || 'Unknown artist'}>{set.artist || 'Unknown artist'}</ArtistNameInline>
      </Text>
      {meta ? (
        <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {meta}
        </Text>
      ) : null}
      <View style={styles.rating} onTouchStart={cancelPendingAdvance}>
        <RatingButtons
          key={set.setId}
          setId={set.setId}
          festivalId={festivalId}
          initial={{ rating: ratedIds[set.setId] ?? null, note: null }}
          showCaption={false}
          showMemory={false}
          onCleared={() => setRatedIds(({ [set.setId]: _cleared, ...rest }) => rest)}
          onRated={(rating) => {
            setRatedIds((prev) => ({ ...prev, [set.setId]: rating }));
            setSeen((prev) => ({ ...prev, [set.setId]: true }));
            AccessibilityInfo.announceForAccessibility('Saved, next set');
            mark(set.setId, true);
            next();
          }}
        />
      </View>
      <Button
        label="Missed it"
        variant={seen[set.setId] === false ? 'primary' : 'secondary'}
        accessibilityState={{ selected: seen[set.setId] === false }}
        onPress={() => {
          mark(set.setId, false);
          setSeen((prev) => ({ ...prev, [set.setId]: false }));
          advance();
        }}
      />
      <View style={styles.navRow}>
        {index > 0 ? <Button label="Back" variant="ghost" onPress={back} style={styles.navButton} /> : null}
        <Button label="Skip" variant="ghost" onPress={advance} style={[styles.navButton, styles.skip]} />
      </View>
      {fullListLink(false)}
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  content: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  // Matches web's max-w-[480px] so the card and buttons do not stretch across a tablet.
  column: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  progress: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  artist: {
    ...typeStyle('display-lg'),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  meta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  fullList: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullListText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
    textDecorationLine: 'underline',
  },
  rail: {
    height: 4,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.border.default,
    overflow: 'hidden',
  },
  railFill: {
    height: '100%',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.aqua,
  },
  navRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  navButton: {
    minHeight: 44,
  },
  skip: {
    marginLeft: 'auto',
  },
  rating: {
    marginVertical: t.spacing[3],
  },
}));
