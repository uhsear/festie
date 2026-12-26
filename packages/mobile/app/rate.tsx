import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, ScrollView, Text, useWindowDimensions, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import { Stack, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchWrap, isApiClientError, mapErrorToUserMessage, markCaught } from '@festie/shared/services';
import { COPY, WRAP_STATE_COPY, signInTo } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { elevation } from '@festie/shared/tokens';
import { festivalLoadState, isWrapUnlocked, isWrapUpcoming, selectSetsToRate } from '@festie/shared/utils';
import { CAUGHT_PAGE_COPY, RATE_PAGE_COPY, ratedLine, rateWhen } from '@festie/shared/utils/caughtRows';
import type { WrapCaughtSet, WrapFestival } from '@festie/shared/types';
import EmptyState from '../components/EmptyState';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import LoadErrorState from '../components/LoadErrorState';
import Button from '../components/Button';
import DisplayWords from '../components/DisplayWords';
import { Skeleton } from '../components/Skeleton';
import RatingButtons from '../components/RatingButtons';
import StageName from '../components/StageName';
import { movedByFinger, rowsJustMoved } from '../components/day/PickMark';
import ProgressLine from '../components/day/ProgressLine';
import { makeStyles, typeScaleCap, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import { ArtistNameInline } from '../components/ArtistName';

const LOAD_ERROR_FALLBACK = 'Something went wrong loading your sets.';
/** From this width on the two answers stand under the question, as on the web. */
const WIDE_W = 1024;

type Loaded = { festival: WrapFestival; sets: WrapCaughtSet[] };

/** One step: a set of the list, asked whether you saw it or, with `five`, how it was. `at` = the length of the list is the end. */
type Step = { at: number; five: boolean };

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
  const { width, fontScale } = useWindowDimensions();
  const archived = useFestivalArchivedById(festivalId);

  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState(LOAD_ERROR_FALLBACK);
  const [notFound, setNotFound] = useState(false);
  const [reload, setReload] = useState(0);
  // Every step so far; the last one is on the screen. Back takes one away.
  const [steps, setSteps] = useState<Step[]>([{ at: 0, five: false }]);
  const step = steps[steps.length - 1]!;
  const index = step.at;
  // A set already marked as seen, such as one added on the caught screen, is not asked about again.
  const five = step.five || data?.sets[index]?.caught === true;
  // Per set, so Back to a set already marked or rated shows what was saved.
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [ratedIds, setRatedIds] = useState<Record<string, number>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const artistRef = useRef<HostInstance>(null);
  const questionRef = useRef<HostInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const userId = useAuthStore((s) => s.user?.id);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const stages = useFestivalDataStore((s) => s.stages);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const isCurrent = festivalId === currentFestival?.id;

  useEffect(() => {
    if (!festivalId || !userId) return;
    let cancelled = false;
    fetchWrap(festivalId)
      .then((res) => {
        if (cancelled) return;
        setData({ festival: res.festival, sets: selectSetsToRate([...res.planned, ...(res.caughtExtra ?? [])], res.festival) });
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
    setSteps((all) => [...all, { at: all[all.length - 1]!.at + 1, five: false }]);
  }, []);
  // The steps that wait for the move to the next set. Skip and Back make new steps, so a wait from before them ends.
  const waiting = useRef<Step[] | null>(null);
  const finger = useRef(false);
  // A press on the rating buttons may clear the rating, and then the pending advance must not fire; a new rating schedules it again.
  const cancelPendingAdvance = useCallback(() => {
    waiting.current = null;
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const startTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(advance, reduceMotion ? 0 : 300);
  }, [advance, reduceMotion]);
  const next = () => {
    waiting.current = steps;
    if (!finger.current) startTimer();
  };
  // A finger on the five steps holds the move, or a choice pressed before it and released after it is lost.
  const holdAdvance = () => {
    finger.current = true;
    if (timer.current) clearTimeout(timer.current);
  };
  // No press counted, for example because the touch was a scroll: the move still comes.
  const releaseAdvance = () => {
    finger.current = false;
    if (waiting.current === steps) startTimer();
  };

  const finished = !!data && index >= data.sets.length && data.sets.length > 0;

  // The arrow in the header, the Back of the phone and the swipe go one step back. On the first step and at the end they
  // leave the screen, and so does everything that is not Back, such as a notification that opens another screen.
  usePreventRemove(steps.length > 1 && !finished, ({ data: { action }, repeat }) => {
    if (action.type !== 'GO_BACK' && action.type !== 'POP') {
      repeat();
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    setSteps((all) => all.slice(0, -1));
  });

  // The button the user just pressed goes with its step, so move screen-reader focus to the new artist, or to the
  // question when the same set asks the next one.
  const shown = useRef(steps);
  useEffect(() => {
    if (shown.current === steps) return;
    shown.current = steps;
    // Steps that go while a finger is on them never tell that it lifted.
    finger.current = false;
    movedByFinger();
    // The scroll offset of the last set would hide this set's name at large text sizes.
    if (!step.five) scrollRef.current?.scrollTo({ y: 0, animated: false });
    const node = findNodeHandle(step.five ? questionRef.current : artistRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [steps, step]);

  // The artist heading unmounts when the queue ends, so say the outcome instead of dropping screen-reader focus.
  const rated = data ? data.sets.filter((q) => ratedIds[q.setId]) : [];
  const doneTitle = rated.length === data?.sets.length ? RATE_PAGE_COPY.allRated : RATE_PAGE_COPY.done;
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

  const header = <Stack.Screen options={{ title: RATE_PAGE_COPY.title, headerShown: true }} />;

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

  const openList = () => router.push({ pathname: '/caught', params: { festival: festivalId } });
  const fullList = { label: RATE_PAGE_COPY.fullListSpoken, onPress: openList, variant: 'ghost' } as const;
  const openWrap = { label: COPY.wrap.open, onPress: () => router.replace({ pathname: '/wrap', params: { festival: festivalId } }) };

  if (!userId) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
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
          illustration="lineup"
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
        <EmptyState title="This festival is archived" message="Ratings are closed." action={openWrap} secondaryAction={fullList} />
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
          illustration="lineup"
          title={WRAP_STATE_COPY.notStarted.title}
          message={RATE_PAGE_COPY.notStarted}
          action={{ label: CAUGHT_PAGE_COPY.browse, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
      </View>
    );
  }

  const over = isWrapUnlocked(data.festival);
  if (data.sets.length === 0) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          illustration="lineup"
          title={over ? `Nothing to rate at ${data.festival.name}` : `Nothing to rate at ${data.festival.name} yet`}
          message={over ? 'Add the sets you saw.' : 'Sets you picked show up here after they end.'}
          secondaryAction={fullList}
        />
      </View>
    );
  }

  if (index >= data.sets.length) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          illustration="done"
          title={doneTitle}
          message={rated.length > 0 ? ratedLine(rated, data.festival.days) : RATE_PAGE_COPY.noneRated}
          action={over ? openWrap : { label: RATE_PAGE_COPY.seeCaught, onPress: openList }}
          secondaryAction={over ? fullList : undefined}
        />
      </View>
    );
  }

  const set = data.sets[index]!;
  const artist = set.artist || 'Unknown artist';
  const when = rateWhen(set, data.festival.days);
  const question = five ? RATE_PAGE_COPY.askRating : RATE_PAGE_COPY.askSeen;
  const wide = width >= WIDE_W;
  const half = [styles.half, { minWidth: 124 * Math.min(fontScale, MAX_FONT_SCALE) }];
  const answers = (
    // The second half of a double tap was aimed at the step before, so it presses nothing here.
    <View style={styles.answers} onStartShouldSetResponderCapture={rowsJustMoved}>
      <Button
        label={RATE_PAGE_COPY.missed}
        variant="quiet"
        size="lg"
        on={seen[set.setId] === false}
        style={half}
        onPress={() => {
          mark(set.setId, false);
          setSeen((prev) => ({ ...prev, [set.setId]: false }));
          advance();
        }}
      />
      <Button
        label={RATE_PAGE_COPY.saw}
        variant="quiet"
        size="lg"
        on={seen[set.setId] === true}
        style={half}
        onPress={() => {
          mark(set.setId, true);
          setSeen((prev) => ({ ...prev, [set.setId]: true }));
          setSteps((all) => [...all, { at: index, five: true }]);
        }}
      />
    </View>
  );
  return (
    <View style={styles.screen}>
      {header}
      <ScrollView ref={scrollRef} style={styles.fill} contentContainerStyle={[styles.content, styles.column, { paddingBottom: insets.bottom + t.spacing[4] }]}
        keyboardShouldPersistTaps="handled">
        <View>
          {isCurrent ? null : (
            <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {data.festival.name}
            </Text>
          )}
          <View style={styles.topLine}>
            <Text style={[styles.quiet, styles.place]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`${index + 1} of ${data.sets.length}`}
            </Text>
            <Button label={RATE_PAGE_COPY.fullList} accessibilityLabel={RATE_PAGE_COPY.fullListSpoken} variant="quiet" onPress={openList} />
            <Button label="Skip" variant="quiet" onPress={advance} />
          </View>
          <ProgressLine value={index + 1} max={data.sets.length} label="Rating progress" />
        </View>
        <View style={styles.act}>
          <Text ref={artistRef} style={styles.artist} maxFontSizeMultiplier={typeScaleCap('display-sm')} accessibilityRole="header">
            <ArtistNameInline name={artist} displayFontSize={styles.artist.fontSize}>{artist}</ArtistNameInline>
          </Text>
          {set.stageName || when ? (
            <View style={styles.facts}>
              {set.stageName ? (
                <StageName color={isCurrent ? stages.find((s) => s.id === set.stageId)?.color : null} name={set.stageName} />
              ) : null}
              {when ? <Text style={styles.quiet}>{when}</Text> : null}
            </View>
          ) : null}
        </View>
        <Text ref={questionRef} style={styles.question} maxFontSizeMultiplier={typeScaleCap('display-lg')}>
          <DisplayWords text={question} fontSize={styles.question.fontSize} />
        </Text>
        {five ? (
          <View style={styles.rating} onTouchStart={holdAdvance} onTouchEnd={releaseAdvance} onTouchCancel={releaseAdvance} onStartShouldSetResponderCapture={rowsJustMoved}>
            <RatingButtons
              key={set.setId}
              setId={set.setId}
              festivalId={festivalId}
              initial={{ rating: ratedIds[set.setId] ?? null, note: null }}
              showHeading={false}
              showCaption={false}
              showMemory={false}
              onChoose={cancelPendingAdvance}
              onKept={(rating) => setRatedIds((prev) => ({ ...prev, [set.setId]: rating }))}
              onCleared={() => setRatedIds(({ [set.setId]: _cleared, ...rest }) => rest)}
              onRated={(rating) => {
                setRatedIds((prev) => ({ ...prev, [set.setId]: rating }));
                // The answer can come after Skip or Back. Then the person is on another step, so stay there.
                if (shown.current !== steps) return;
                AccessibilityInfo.announceForAccessibility('Saved, next set');
                mark(set.setId, true);
                next();
              }}
            />
          </View>
        ) : wide ? (
          <View style={styles.wideAnswers}>{answers}</View>
        ) : null}
      </ScrollView>
      {five || wide ? null : <View style={[styles.dock, { marginBottom: insets.bottom + t.spacing[2] }]}>{answers}</View>}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  fill: {
    flex: 1,
  },
  content: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  // The width for reading, the same as on the web.
  column: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  quiet: {
    ...typeStyle('label', 400, { brandFace: true, tabular: true }),
    color: t.colors.text.secondary,
  },
  topLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
    marginBottom: t.spacing[1],
  },
  place: {
    marginRight: 'auto',
  },
  act: {
    marginTop: t.spacing[5],
    alignItems: 'center',
    gap: t.spacing[1],
  },
  artist: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 10,
  },
  question: {
    ...typeStyle('display-lg'),
    marginTop: t.spacing[5],
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  rating: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  answers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  // Two bases and the gap stay under the full width, so both fit on one line and grow to equal halves.
  half: {
    flexBasis: '45%',
    flexGrow: 1,
    maxWidth: '100%',
  },
  wideAnswers: {
    marginTop: t.spacing[5],
  },
  dock: {
    marginHorizontal: t.spacing[2],
    padding: t.spacing[3],
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    borderRadius: t.radii.lg,
    backgroundColor: t.colors.bg.card,
    ...elevation.low,
  },
}));
