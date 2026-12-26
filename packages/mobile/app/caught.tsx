import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  SectionList,
  Text,
  View,
  type HostInstance,
  type TextInputInstance,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, fetchWrap, isApiClientError, markCaught, mapErrorToUserMessage } from '@festie/shared/services';
import { COPY, RATING_LABEL, WRAP_STATE_COPY } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { duration } from '@festie/shared/tokens';
import {
  applyCaughtMark,
  archivedCountLine,
  archivedMark,
  artistDisplayName,
  buildCaughtChecklist,
  CAUGHT_COPY,
  caughtDayLabel,
  caughtSetFromLineup,
  festivalLoadState,
  findSetsToAdd,
  isWrapUnlocked,
  isWrapUpcoming,
  lineupFromDays,
  undoCaughtMark,
  wrapRow,
} from '@festie/shared/utils';
import {
  applyRating,
  billedTarget,
  CAUGHT_PAGE_COPY,
  caughtCountLine,
  caughtRowWords,
  dayOpensFirst,
  ratingPillLabel,
  startDayLabel,
} from '@festie/shared/utils/caughtRows';
import { setRowWords } from '@festie/shared/utils/dayRows';
import type { ChecklistRow } from '@festie/shared/utils';
import type { FestivalDay, FestivalSet, Stage, WrapCaughtSet, WrapResponse } from '@festie/shared/types';
import EmptyState from '../components/EmptyState';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import LoadErrorState from '../components/LoadErrorState';
import Button from '../components/Button';
import Notice from '../components/Notice';
import Sign from '../components/Sign';
import TextField from '../components/TextField';
import { Skeleton } from '../components/Skeleton';
import RatingButtons from '../components/RatingButtons';
import Row from '../components/Row';
import SeenToggle from '../components/SeenToggle';
import { movedByFinger, rowsJustMoved } from '../components/day/PickMark';
import SetRow from '../components/day/SetRow';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { artistOpenActions } from '../components/ArtistName';
import { RATING_SIGN } from '../lib/ratingIcon';

interface FestivalDetail {
  days: (FestivalDay & { sets?: FestivalSet[] })[];
  stages?: Stage[];
  b2bSeparator?: string;
}

const SAVE_ERROR = "Couldn't save that. Try again.";

const dayKeyOf = (dayIndex: number | null) => String(dayIndex ?? 'tba');

/**
 * "What you caught": every pick for a festival plus sets the user added,
 * grouped by day, with Saw it / Missed it marks and the rating of each. Marks and ratings
 * queue offline. On an archived festival the server refuses both, so the rows are plain text.
 */
export default function CaughtScreen() {
  const { festival: festivalParam } = useLocalSearchParams<{ festival?: string }>();
  const currentId = useFestivalDataStore((s) => s.currentFestival?.id);
  // Keyed so a festival switch drops the old festival's rows, marks and cached lineup.
  const festivalId = festivalParam || currentId;
  return <CaughtBody key={festivalId ?? 'none'} />;
}

function CaughtBody() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const { festival: festivalParam } = useLocalSearchParams<{ festival?: string }>();
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const storeSets = useFestivalDataStore((s) => s.sets) as FestivalSet[];
  const storeStages = useFestivalDataStore((s) => s.stages);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const userId = useAuthStore((s) => s.user?.id);
  const festivalId = festivalParam || currentFestival?.id;
  const isCurrent = !!festivalId && festivalId === currentFestival?.id;
  const archived = useFestivalArchivedById(festivalId);

  const addRef = useRef<HostInstance>(null);
  // Section header nodes by day, so Remove can land screen reader focus on the day instead of the list top.
  const dayHeaderRefs = useRef(new Map<string, HostInstance>());
  const [data, setData] = useState<WrapResponse | null>(null);
  /** The list on the screen, for a mark that is made later than the render of its row. */
  const latest = useRef(data);
  useLayoutEffect(() => {
    latest.current = data;
  }, [data]);
  /** How many marks and ratings changed here. */
  const changes = useRef(0);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>(COPY.festivalLoad.errorBody);
  const [notFound, setNotFound] = useState(false);
  const [reload, setReload] = useState(0);
  const [retrying, setRetrying] = useState(false);
  // What the person opened or closed. A day without an entry keeps the way it started.
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  // The set marked last: only its five steps fade in, not every row that scrolls into view.
  const [marked, setMarked] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!festivalId) return;
      let cancelled = false;
      const before = changes.current;
      fetchWrap(festivalId)
        .then((res) => {
          if (cancelled) return;
          // A list that was asked for before the last change holds the old mark or rating.
          if (changes.current === before) setData(res);
          setError(false);
          setRetrying(false);
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          setNotFound(isApiClientError(e) && e.status === 404);
          setErrorMessage(isApiClientError(e) ? mapErrorToUserMessage(e, COPY.festivalLoad.errorBody) : COPY.festivalLoad.errorBody);
          setError(true);
          setRetrying(false);
        });
      return () => {
        cancelled = true;
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload is the retry trigger: bumping it refetches
    }, [festivalId, reload]),
  );

  // Tell screen reader users the list is stale; only a refetch that fails with data in hand shows the banner.
  const stale = error && !!data;
  useEffect(() => {
    if (stale) AccessibilityInfo.announceForAccessibility(CAUGHT_COPY.staleBanner);
  }, [stale]);

  const showError = useCallback((e: unknown) => {
    useUIStore.getState().showToast(mapErrorToUserMessage(e, SAVE_ERROR), { kind: 'error' });
  }, []);

  const mark = useCallback(
    (setId: string, next: boolean | null, announce: string, added?: WrapCaughtSet, onSaved?: () => void) => {
      if (!userId) return;
      const before = wrapRow(latest.current, setId);
      changes.current += 1;
      setData((w) => (w ? applyCaughtMark(w, setId, next, added) : w));
      setMarked(setId);
      // Add and Remove show a toast that announces itself, so they pass '' to avoid a double announcement.
      if (announce) AccessibilityInfo.announceForAccessibility(announce);
      // They show it from onSaved, so a refused mark says only that it was not saved.
      markCaught(setId, next, userId).then(onSaved).catch((e) => {
        haptics.warning();
        showError(e);
        // Not left to the new list, because the next mark or rating makes the screen drop that one.
        setData((w) => (w ? undoCaughtMark(w, setId, next, before) : w));
        setReload((n) => n + 1);
      });
    },
    [userId, haptics, showError],
  );
  const putRating = useCallback((setId: string, rating: number | null) => {
    changes.current += 1;
    setData((w) => (w ? applyRating(w, setId, rating) : w));
  }, []);

  // Remove or Add unmounts the focused control; move screen reader focus to a stable node.
  const focusNode = useCallback((node: HostInstance | null) => {
    requestAnimationFrame(() => {
      const handle = node ? findNodeHandle(node) : null;
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    });
  }, []);

  const checklist = useMemo(() => (data ? buildCaughtChecklist(data) : null), [data]);
  const countLine = useMemo(() => {
    if (!checklist) return '';
    return archived ? archivedCountLine(checklist) : caughtCountLine(checklist.counts);
  }, [checklist, archived]);

  // Remove unmounts its button; land on the day, or on the add button when the day is gone.
  // Only once the list is drawn again: a day that is about to go takes the focus with it.
  const removedFrom = useRef<string | null>(null);
  useEffect(() => {
    const dayKey = removedFrom.current;
    if (dayKey === null) return;
    removedFrom.current = null;
    focusNode(dayHeaderRefs.current.get(dayKey) ?? addRef.current);
  }, [checklist, focusNode]);

  const sections = useMemo(
    () =>
      (checklist?.days ?? []).map((d, i, all) => {
        const dayKey = dayKeyOf(d.dayIndex);
        const open = folds[dayKey] ?? dayOpensFirst(all, i);
        return { title: d.label, dayKey, open, count: d.rows.length, data: open ? d.rows : [] };
      }),
    [checklist, folds],
  );

  // The lineup in hand. A set of another festival has no screen here, so its row opens the artist.
  const lineup = useMemo(() => new Map(isCurrent ? storeSets.map((s) => [s.id, s]) : []), [isCurrent, storeSets]);
  const colors = useMemo(() => new Map(isCurrent ? storeStages.map((s) => [s.id, s.color]) : []), [isCurrent, storeStages]);
  const b2bSeparator = isCurrent ? currentFestival?.b2bSeparator : undefined;
  const days = data?.festival.days;
  const renderRow = useCallback(
    ({ item, index }: { item: ChecklistRow; index: number }) => {
      const words = caughtRowWords(item, days ?? []);
      const artist = words.name;
      const set = lineup.get(item.setId);
      const added = item.added && !archived;
      const removed = `Removed mark for ${artist}`;
      const toggle = (value: boolean, done: string) =>
        item.caught === value ? mark(item.setId, null, removed) : mark(item.setId, value, done);
      return (
        <View>
          <SetRow
            words={words}
            stageColor={item.stageId ? colors.get(item.stageId) : null}
            onOpen={openRow(item.artist, set, b2bSeparator, (id) => router.push(`/set/${id}`))}
            actions={set ? artistOpenActions(set, b2bSeparator) : undefined}
            first={index === 0}
            childrenSpoken={added ? CAUGHT_PAGE_COPY.added : undefined}
            end={archived ? (
              <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {archivedMark(item)}
              </Text>
            ) : !item.started ? (
              <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {CAUGHT_PAGE_COPY.notPlayed}
              </Text>
            ) : item.added ? (
              <Button
                label="Remove"
                variant="quiet"
                accessibilityLabel={`Remove ${artist}`}
                onPress={() => {
                  removedFrom.current = dayKeyOf(item.dayIndex);
                  mark(item.setId, null, '', undefined, () => useUIStore.getState().showToast(`Removed ${artist}`, { kind: 'success' }));
                }}
              />
            ) : (
              <SeenToggle
                name={artist}
                value={item.caught}
                onChange={(next) => toggle(next, next ? `Marked ${artist} as seen` : `Marked ${artist} as missed`)}
              />
            )}
          >
            {added ? (
              <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {CAUGHT_PAGE_COPY.added}
              </Text>
            ) : null}
          </SetRow>
          {!archived && item.started && (item.caught === true || item.added) ? (
            <RowRating
              key={item.setId}
              setId={item.setId}
              festivalId={festivalId ?? ''}
              name={artist}
              rating={item.rating}
              fadeIn={marked === item.setId}
              focusNode={focusNode}
              onRated={(rating) => {
                putRating(item.setId, rating);
                if (item.caught !== true) mark(item.setId, true, `Marked ${artist} as seen`);
              }}
              onKept={(rating) => putRating(item.setId, rating)}
              onCleared={() => putRating(item.setId, null)}
            />
          ) : null}
        </View>
      );
    },
    [mark, putRating, marked, festivalId, styles, focusNode, b2bSeparator, archived, days, lineup, colors, router],
  );

  const header = <Stack.Screen options={{ title: CAUGHT_COPY.title, headerShown: true }} />;
  const loadingView = (
    <View style={styles.screen}>
      {header}
      <View style={styles.content} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your sets" accessibilityState={{ busy: true }}>
        <Skeleton card height={96} />
      </View>
    </View>
  );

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
        <EmptyState illustration="lineup" title={COPY.festivalLoad.noneTitle} message={COPY.festivalLoad.noneBody}
          action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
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
          action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
      </View>
    );
  }

  if (error && !data) {
    return (
      <View style={styles.screen}>
        {header}
        <LoadErrorState
          title={CAUGHT_COPY.loadErrorTitle}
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

  if (!data || !checklist || archived === undefined) return loadingView;

  const browse = { label: CAUGHT_PAGE_COPY.browse, onPress: () => router.navigate(SCHEDULE_HREF) };

  if (isWrapUpcoming(data.festival)) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          illustration="lineup"
          title={WRAP_STATE_COPY.notStarted.title}
          message={CAUGHT_PAGE_COPY.empty.text}
          action={browse}
        />
      </View>
    );
  }

  const isEmpty = checklist.days.length === 0;
  // On a finished festival with nothing in the list, Add is the only way on.
  const addOnly = isEmpty && isWrapUnlocked(data.festival);
  const counts = (
    <View style={styles.counts}>
      {isCurrent ? null : (
        <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {data.festival.name}
        </Text>
      )}
      {countLine ? (
        <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLiveRegion="polite">
          {countLine}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      {header}
      <SectionList
        sections={sections}
        keyExtractor={(r) => r.setId}
        renderItem={renderRow}
        renderSectionHeader={({ section }) => (
          <DayHeader
            ref={(node) => {
              if (node) dayHeaderRefs.current.set(section.dayKey, node);
              else dayHeaderRefs.current.delete(section.dayKey);
            }}
            title={section.title}
            count={section.count}
            open={section.open}
            onToggle={() => setFolds((f) => ({ ...f, [section.dayKey]: !section.open }))}
          />
        )}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[styles.content, isEmpty && styles.fill, { paddingBottom: insets.bottom + t.spacing[6] }]}
        ListHeaderComponentStyle={isEmpty && styles.middle}
        ListHeaderComponent={
          <View style={styles.top}>
            {error ? (
              <Notice
                tone="wait"
                sign={(size, color) => <Sign name="cloud-off" size={size} color={color} />}
                text={CAUGHT_COPY.staleBanner}
                action={
                  <Button
                    label="Try again"
                    variant="quiet"
                    loading={retrying}
                    onPress={() => {
                      setRetrying(true);
                      setReload((n) => n + 1);
                    }}
                  />
                }
              />
            ) : null}
            {isEmpty ? (
              <EmptyState
                align="top"
                illustration="lineup"
                title={archived ? 'Nothing marked' : CAUGHT_PAGE_COPY.empty.title}
                message={
                  archived
                    ? "You didn't pick or mark any sets at this festival."
                    : isWrapUnlocked(data.festival)
                      ? 'Add a set you caught.'
                      : CAUGHT_PAGE_COPY.empty.text
                }
                action={archived || addOnly ? undefined : browse}
              />
            ) : null}
            {archived && !isEmpty ? counts : null}
            {archived ? null : (
              <AddPanel
                festivalId={festivalId}
                data={data}
                lead={isEmpty ? null : counts}
                primary={addOnly}
                buttonRef={addRef}
                mark={mark}
                focusNode={focusNode}
              />
            )}
          </View>
        }
      />
    </View>
  );
}

/**
 * What a tap on a row opens: the set, when its lineup is loaded, else its artists. A missing artist opens nothing, so
 * there is no sheet for a made-up artist.
 */
function openRow(
  artist: string | null,
  set: FestivalSet | undefined,
  separator: string | undefined,
  openSet: (setId: string) => void,
): (() => void) | undefined {
  if (set) return () => openSet(set.id);
  return artist ? () => useArtistSheetStore.getState().open(billedTarget(artist, separator)) : undefined;
}

/** The heading of a day: its name, how many sets, and a sign that says if it is open. The whole line opens and closes it. */
function DayHeader({ ref, title, count, open, onToggle }: { ref: Ref<HostInstance>; title: string; count: number; open: boolean; onToggle: () => void }) {
  const styles = useStyles();
  const words = count.toLocaleString('en-US');
  return (
    <Row
      ref={ref}
      style={styles.day}
      onPress={onToggle}
      expanded={open}
      name={
        <View style={styles.dayWords}>
          <Text style={styles.dayName}>{title}</Text>
          <Text style={styles.quiet} accessibilityLabel={`${words} ${count === 1 ? 'set' : 'sets'}`}>
            {words}
          </Text>
        </View>
      }
    />
  );
}

/** The rating of a set you saw: the five steps until one is chosen, then a pill with its word. A tap on the pill opens them again. */
function RowRating({
  setId,
  festivalId,
  name,
  rating,
  fadeIn,
  focusNode,
  onRated,
  onKept,
  onCleared,
}: {
  setId: string;
  festivalId: string;
  name: string;
  rating: number | null;
  fadeIn: boolean;
  focusNode: (node: HostInstance | null) => void;
  onRated: (rating: number) => void;
  onKept: (rating: number) => void;
  onCleared: () => void;
}) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const [picking, setPicking] = useState(rating === null);
  const [touched, setTouched] = useState(false);
  const pillRef = useRef<HostInstance>(null);
  const steps = picking || rating === null;
  const label = rating === null ? '' : RATING_LABEL[rating]!;

  // The control that was pressed is gone, so the focus of a screen reader goes to what took its place.
  useEffect(() => {
    if (!touched) return;
    // The steps stand where the pill was, and the other way round.
    movedByFinger();
    if (steps) AccessibilityInfo.announceForAccessibility(`Rate ${name}`);
    else focusNode(pillRef.current);
  }, [touched, steps, name, focusNode]);

  return (
    <Animated.View
      key={String(steps)}
      entering={reduceMotion ? undefined : fadeIn || touched ? FadeIn.duration(duration.med) : undefined}
      style={styles.rating}
      onStartShouldSetResponderCapture={rowsJustMoved}
    >
      {steps ? (
        <RatingButtons
          setId={setId}
          festivalId={festivalId}
          name={name}
          initial={{ rating, note: null }}
          showSummary={false}
          showMemory={false}
          showCaption={false}
          showHeading={false}
          onRated={(n) => {
            setTouched(true);
            setPicking(false);
            onRated(n);
          }}
          onKept={(n) => {
            // The steps stay open, beside the message of the refused choice.
            setPicking(true);
            onKept(n);
          }}
          onCleared={() => {
            setPicking(true);
            onCleared();
          }}
        />
      ) : (
        <Button
          ref={pillRef}
          label={label}
          variant="quiet"
          icon={(size, color) => <Sign name={RATING_SIGN[rating]!} size={size} color={color} />}
          accessibilityLabel={ratingPillLabel(name, label)}
          onPress={() => {
            setTouched(true);
            setPicking(true);
          }}
          style={styles.pill}
        />
      )}
    </Animated.View>
  );
}

/**
 * The "Add a set I caught" section. It owns the search query, so typing re-renders only this panel and not the
 * hundreds of rows in the list beside it.
 */
function AddPanel({
  festivalId,
  data,
  lead,
  primary,
  buttonRef,
  mark,
  focusNode,
}: {
  festivalId: string;
  data: WrapResponse;
  /** The words left of the button. Without them the button stands in the middle, under the empty state. */
  lead: ReactNode;
  primary: boolean;
  buttonRef: Ref<HostInstance>;
  mark: (setId: string, next: boolean | null, announce: string, added?: WrapCaughtSet, onSaved?: () => void) => void;
  focusNode: (node: HostInstance | null) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const storeSets = useFestivalDataStore((s) => s.sets) as FestivalSet[];
  const storeDays = useFestivalDataStore((s) => s.days);
  const storeStages = useFestivalDataStore((s) => s.stages);
  const isCurrent = festivalId === currentFestival?.id;
  const inputRef = useRef<TextInputInstance>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<FestivalDetail | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [detailTry, setDetailTry] = useState(0);

  // A past festival's lineup is fetched once, when the add section first opens.
  useEffect(() => {
    if (!adding || isCurrent || !festivalId || detail) return;
    let cancelled = false;
    api
      .get<FestivalDetail>(`/festivals/${festivalId}`)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setDetailError(false);
      })
      .catch(() => {
        if (!cancelled) setDetailError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [adding, isCurrent, festivalId, detail, detailTry]);

  const lineup = useMemo(
    () => (isCurrent ? storeSets : detail ? lineupFromDays(detail.days) : []),
    [isCurrent, storeSets, detail],
  );
  const lineupDays = (isCurrent ? storeDays : (detail?.days ?? [])) as FestivalDay[];
  const stages = useMemo(
    () => (isCurrent ? storeStages : (detail?.stages ?? [])) as Stage[],
    [isCurrent, storeStages, detail],
  );
  const b2bSeparator = isCurrent ? currentFestival?.b2bSeparator : detail?.b2bSeparator;
  const ready = (isCurrent || !!detail) && !detailError;
  const asked = query.trim();

  // Typing stays responsive: the lineup search runs on the deferred query, not on every keystroke.
  const deferredQuery = useDeferredValue(query);
  const { sets: results, truncated } = useMemo(() => {
    if (!data) return { sets: [], truncated: false };
    return findSetsToAdd({
      wrap: data,
      lineup,
      days: lineupDays,
      query: deferredQuery,
      stages,
      // eslint-disable-next-line react-hooks/purity -- recomputed only when the inputs change; wall-clock is an input
      nowMs: Date.now(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lineupDays follows lineup
  }, [data, lineup, deferredQuery, stages]);

  // Sits in the list header, under the empty state, so it never hides below hundreds of rows.
  return (
    <View style={styles.addSection}>
      <View style={[styles.addLine, !lead && styles.addMiddle]}>
        {lead}
        <Button
          ref={buttonRef}
          label={CAUGHT_PAGE_COPY.add}
          accessibilityLabel={CAUGHT_PAGE_COPY.addField}
          variant={primary ? 'primary' : 'quiet'}
          icon={(size, color) => <Sign name="plus" size={size} color={color} />}
          accessibilityState={{ expanded: adding }}
          onPress={() => setAdding((v) => !v)}
        />
      </View>
      {adding ? (
        <View style={styles.addBody}>
          <TextField
            inputRef={inputRef}
            label={CAUGHT_PAGE_COPY.addField}
            search
            rowStyle={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder={CAUGHT_PAGE_COPY.addHint}
            returnKeyType="search"
            autoFocus
          />
          {!asked && ready && lineup.length === 0 ? (
            <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              No lineup is published yet.
            </Text>
          ) : null}
          {detailError ? (
            <LoadErrorState
              compact
              title="Couldn't load the lineup."
              action={{
                label: 'Try again',
                onPress: () => {
                  setDetailError(false);
                  setDetailTry((n) => n + 1);
                },
              }}
            />
          ) : null}
          {!isCurrent && !detail && !detailError ? (
            <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading the lineup" accessibilityState={{ busy: true }}>
              <Skeleton card height={64} />
            </View>
          ) : null}
          {asked && ready && results.length === 0 ? (
            <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`No sets match "${asked}". ${CAUGHT_PAGE_COPY.alreadyIn}`}
            </Text>
          ) : null}
          {truncated ? (
            <Text style={styles.quiet} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`Showing the first ${results.length}. Keep typing to narrow.`}
            </Text>
          ) : null}
          <Text accessibilityLiveRegion="polite" style={styles.srOnly}>
            {asked && ready ? (results.length === 0 ? 'No sets match' : `${results.length} ${results.length === 1 ? 'set' : 'sets'}`) : ''}
          </Text>
          <View>
            {results.map((set, i) => {
              const artist = artistDisplayName(set, b2bSeparator);
              const stage = stages.find((s) => s.id === set.stageId);
              // The list groups by festival day; the row names the day the set starts on.
              const listDay = set.dayIndex == null ? COPY.tba.time : caughtDayLabel(lineupDays[set.dayIndex], set.dayIndex);
              return (
                <SetRow
                  key={set.id}
                  words={setRowWords(set, { stageName: stage?.name, separator: b2bSeparator, day: startDayLabel(set, lineupDays) })}
                  stageColor={stage?.color}
                  onOpen={openRow(artist, isCurrent ? set : undefined, b2bSeparator, (id) => router.push(`/set/${id}`))}
                  actions={artistOpenActions(set, b2bSeparator)}
                  first={i === 0}
                  end={
                    <Button
                      label="Add"
                      variant="quiet"
                      icon={(size, color) => <Sign name="plus" size={size} color={color} />}
                      accessibilityLabel={`Add ${artist}`}
                      onPress={() => {
                        mark(set.id, true, '', caughtSetFromLineup(set, stage?.name ?? null, b2bSeparator), () =>
                          useUIStore.getState().showToast(`Added ${artist} to ${listDay}`, { kind: 'success' }),
                        );
                        setQuery('');
                        focusNode(inputRef.current);
                      }}
                    />
                  }
                />
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  // The width for reading, the same as on the web.
  content: { padding: t.spacing[4], width: '100%', maxWidth: 640, alignSelf: 'center' },
  fill: { flexGrow: 1 },
  middle: { flexGrow: 1, justifyContent: 'center' },
  top: { gap: t.spacing[3] },
  counts: { flex: 1, minWidth: 96 },
  quiet: { ...typeStyle('label', 400, { brandFace: true, tabular: true }), color: t.colors.text.secondary },
  day: { marginTop: t.spacing[4] },
  dayWords: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.spacing[2] },
  dayName: { ...typeStyle('display-sm'), color: t.colors.text.primary, flexShrink: 1 },
  // Under the words of the row, which start 16 after its rail.
  rating: { paddingLeft: t.spacing[4], paddingBottom: t.spacing[3], maxWidth: 376 },
  pill: { alignSelf: 'flex-start' },
  addSection: { gap: t.spacing[3] },
  addLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing[2] },
  addMiddle: { justifyContent: 'center' },
  addBody: { gap: t.spacing[2] },
  input: { marginBottom: 0 },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
}));
