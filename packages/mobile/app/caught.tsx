import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  SectionList,
  Text,
  View,
  type HostInstance,
  type StyleProp,
  type TextStyle,
  type TextInputInstance,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { api, fetchWrap, isApiClientError, markCaught, mapErrorToUserMessage } from '@festie/shared/services';
import { COPY, RATING_LABEL, WRAP_STATE_COPY } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import {
  applyCaughtMark,
  artistDisplayName,
  billedNameSegments,
  buildCaughtChecklist,
  CAUGHT_COPY,
  caughtDayLabel,
  caughtSetFromLineup,
  checklistCountLine,
  festivalLoadState,
  findSetsToAdd,
  formatTime,
  isWrapUnlocked,
  isWrapUpcoming,
  lineupFromDays,
  resolveFestivalTimeZone,
} from '@festie/shared/utils';
import type { ChecklistRow } from '@festie/shared/utils';
import type { FestivalDay, FestivalSet, Stage, WrapCaughtSet, WrapResponse } from '@festie/shared/types';
import EmptyState from '../components/EmptyState';
import { SCHEDULE_HREF } from '../lib/dayOfRoutes';
import LoadErrorState from '../components/LoadErrorState';
import Button from '../components/Button';
import TextField from '../components/TextField';
import { Skeleton } from '../components/Skeleton';
import RatingButtons from '../components/RatingButtons';
import SeenToggle from '../components/SeenToggle';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { ArtistNameButton } from '../components/ArtistName';

interface FestivalDetail {
  days: (FestivalDay & { sets?: FestivalSet[] })[];
  stages?: Stage[];
  b2bSeparator?: string;
}

const SAVE_ERROR = "Couldn't save that. Try again.";

const dayKeyOf = (dayIndex: number | null) => String(dayIndex ?? 'tba');

/** Marked seen, or rated and not marked missed: the same rule as the server's Wrap stats. */
const sawSet = (row: ChecklistRow) => row.caught === true || (row.caught === null && row.rating !== null);

/** The one word at the right of a row on an archived festival, where no mark can change. */
function archivedMark(row: ChecklistRow): string {
  if (row.caught === false) return 'Missed it';
  if (!sawSet(row)) return 'Not marked';
  return row.rating === null ? 'Saw it' : `Saw it · ${RATING_LABEL[row.rating]}`;
}

/** A caught row's name: each B2B artist opens its own sheet; a missing artist is plain text, not a made-up artist. */
function BilledName({ name, separator, textStyle }: { name: string | null | undefined; separator?: string; textStyle: StyleProp<TextStyle> }) {
  if (!name) return <Text style={textStyle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{CAUGHT_COPY.unknownArtist}</Text>;
  const segments = billedNameSegments(name, separator);
  if (segments.length === 1) return <ArtistNameButton target={segments[0]!.target} textStyle={textStyle}>{name}</ArtistNameButton>;
  const sep = separator || 'b2b';
  return (
    // Each artist is its own ArtistNameButton so it gets the 44 px hit slop; a Text run is only line-height tall.
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4 }}>
      {segments.map((seg, i) => (
        <View key={`${seg.label}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', columnGap: 4, maxWidth: '100%' }}>
          {i > 0 ? (
            <Text style={textStyle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {sep}
            </Text>
          ) : null}
          <ArtistNameButton target={seg.target} textStyle={textStyle}>
            {seg.label}
          </ArtistNameButton>
        </View>
      ))}
    </View>
  );
}

/**
 * "What you caught": every pick for a festival plus sets the user added,
 * grouped by day, with Saw it / Missed it marks and the rating row. All marks go
 * through markCaught so they queue offline. Ratings stay online-only on mobile.
 * On an archived festival the server refuses marks and ratings, so the rows are plain text.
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
  const largeText = useLargeText();
  const haptics = useHaptics();
  const { festival: festivalParam } = useLocalSearchParams<{ festival?: string }>();
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const festivalsLoading = useFestivalDataStore((s) => s.isLoading);
  const festivalsError = useFestivalDataStore((s) => s.error);
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const userId = useAuthStore((s) => s.user?.id);
  const festivalId = festivalParam || currentFestival?.id;
  const isCurrent = !!festivalId && festivalId === currentFestival?.id;
  const archived = useFestivalArchivedById(festivalId);

  const subtitleRef = useRef<HostInstance>(null);
  // Section header nodes by day, so Remove can land screen reader focus on the day instead of the list top.
  const dayHeaderRefs = useRef(new Map<string, HostInstance>());
  const [data, setData] = useState<WrapResponse | null>(null);
  const [error, setError] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [reload, setReload] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!festivalId) return;
      let cancelled = false;
      fetchWrap(festivalId)
        .then((res) => {
          if (cancelled) return;
          setData(res);
          setError(false);
          setRetrying(false);
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          setNotFound(isApiClientError(e) && e.status === 404);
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
    (setId: string, next: boolean | null, announce: string, added?: WrapCaughtSet) => {
      if (!userId) return;
      setData((w) => (w ? applyCaughtMark(w, setId, next, added) : w));
      // Add and Remove show a toast that announces itself, so they pass '' to avoid a double announcement.
      if (announce) AccessibilityInfo.announceForAccessibility(announce);
      markCaught(setId, next, userId).catch((e) => {
        haptics.warning();
        showError(e);
        setReload((n) => n + 1);
      });
    },
    [userId, haptics, showError],
  );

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
    if (!archived) return checklistCountLine(checklist.counts);
    // Nothing can be marked any more, and a rated set reads "Saw it" in the rows, so the count includes it.
    const saw = checklist.days.flatMap((d) => d.rows).filter(sawSet).length;
    return checklistCountLine({ ...checklist.counts, saw, toMark: 0 });
  }, [checklist, archived]);
  const sections = useMemo(
    () => (checklist ? checklist.days.map((d) => ({ title: d.label, dayKey: dayKeyOf(d.dayIndex), data: d.rows })) : []),
    [checklist],
  );

  const b2bSeparator = isCurrent ? currentFestival?.b2bSeparator : undefined;
  const renderRow = useCallback(
    ({ item }: { item: ChecklistRow }) => {
    const artist = item.artist || CAUGHT_COPY.unknownArtist;
    const meta = [item.stageName, item.startTime ? formatTime(item.startTime) : null].filter(Boolean).join(' · ');
    const removed = `Removed mark for ${artist}`;
    const toggle = (value: boolean, done: string) =>
      item.caught === value ? mark(item.setId, null, removed) : mark(item.setId, value, done);
    return (
      <View style={styles.row}>
        <View style={[styles.rowHead, largeText && styles.rowHeadStacked]}>
          <View style={styles.rowText}>
            <BilledName name={item.artist} separator={b2bSeparator} textStyle={[styles.artist, item.caught === false && styles.artistMissed]} />
            {meta ? (
              <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {meta}
              </Text>
            ) : null}
            {item.added && !archived ? (
              <Text style={styles.tag} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Added
              </Text>
            ) : null}
          </View>
          {archived ? (
            <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {archivedMark(item)}
            </Text>
          ) : !item.started ? (
            <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Not played yet
            </Text>
          ) : item.added ? (
            <Button
              label="Remove"
              variant="ghost"
              accessibilityLabel={`Remove ${artist}`}
              onPress={() => {
                mark(item.setId, null, '');
                useUIStore.getState().showToast(`Removed ${artist}`, { kind: 'success' });
                focusNode(dayHeaderRefs.current.get(dayKeyOf(item.dayIndex)) ?? subtitleRef.current);
              }}
            />
          ) : (
            <SeenToggle
              name={artist}
              value={item.caught}
              onChange={(next) => toggle(next, next ? `Marked ${artist} as seen` : `Marked ${artist} as missed`)}
            />
          )}
        </View>
        {!archived && item.started && (item.caught === true || item.added) ? (
          <RatingButtons
            key={item.setId}
            setId={item.setId}
            festivalId={festivalId ?? ''}
            name={artist}
            initial={{ rating: item.rating, note: null }}
            compact
            showMemory={false}
            showCaption={false}
            showHeading={false}
            onRated={() => {
              if (item.caught !== true) mark(item.setId, true, `Marked ${artist} as seen`);
            }}
          />
        ) : null}
      </View>
    );
    },
    [mark, largeText, festivalId, styles, focusNode, b2bSeparator, archived],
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
        <EmptyState icon="musical-notes-outline" title={COPY.festivalLoad.noneTitle} message={COPY.festivalLoad.noneBody}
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
          icon="musical-notes-outline"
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
          message={COPY.festivalLoad.errorBody}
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

  if (isWrapUpcoming(data.festival)) {
    return (
      <View style={styles.screen}>
        {header}
        <EmptyState
          icon="musical-notes-outline"
          title={WRAP_STATE_COPY.notStarted.title}
          message={WRAP_STATE_COPY.notStarted.description}
          action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
        />
      </View>
    );
  }


  return (
    <View style={styles.screen}>
      {header}
      <SectionList
        sections={sections}
        keyExtractor={(r) => r.setId}
        renderItem={renderRow}
        renderSectionHeader={({ section }) => (
          <Text
            ref={(node) => {
              if (node) dayHeaderRefs.current.set(section.dayKey, node);
              else dayHeaderRefs.current.delete(section.dayKey);
            }}
            style={styles.dayHeader}
            accessibilityRole="header"
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {section.title}
          </Text>
        )}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.top}>
            <Text ref={subtitleRef} style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {data.festival.name}
            </Text>
            {countLine ? (
              <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLiveRegion="polite">
                {countLine}
              </Text>
            ) : null}
            {error ? (
              <View style={styles.stale}>
                <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {CAUGHT_COPY.staleBanner}
                </Text>
                <Button
                  label="Try again"
                  variant="secondary"
                  size="sm"
                  loading={retrying}
                  onPress={() => {
                    setRetrying(true);
                    setReload((n) => n + 1);
                  }}
                />
              </View>
            ) : null}
            {checklist.days.length === 0 ? (
              <EmptyState
                icon="musical-notes-outline"
                title={archived ? 'Nothing marked' : 'Nothing to check off yet'}
                message={archived ? "You didn't pick or mark any sets at this festival." : 'Pick sets from the lineup, or add a set you caught.'}
              />
            ) : archived ? null : (
              <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {CAUGHT_COPY.rateHint}
              </Text>
            )}
            {archived ? null : (
              <AddPanel
                festivalId={festivalId}
                data={data}
                onlyAction={checklist.days.length === 0}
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
 * The "Add a set I caught" section. It owns the search query, so typing re-renders only this panel and not the
 * hundreds of rows in the list beside it.
 */
function AddPanel({
  festivalId,
  data,
  onlyAction,
  mark,
  focusNode,
}: {
  festivalId: string;
  data: WrapResponse;
  onlyAction: boolean;
  mark: (setId: string, next: boolean | null, announce: string, added?: WrapCaughtSet) => void;
  focusNode: (node: HostInstance | null) => void;
}) {
  const styles = useStyles();
  const largeText = useLargeText();
  const t = useTokens();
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
  const stageName = useCallback((id?: string | null) => stages.find((s) => s.id === id)?.name ?? null, [stages]);

  // Typing stays responsive: the lineup search runs on the deferred query, not on every keystroke.
  const deferredQuery = useDeferredValue(query);
  const { sets: results, truncated } = useMemo(() => {
    if (!data) return { sets: [], truncated: false };
    return findSetsToAdd({
      lineup,
      days: lineupDays,
      excludeIds: new Set([...data.planned, ...(data.caughtExtra ?? [])].map((s) => s.setId)),
      query: deferredQuery,
      stages,
      // eslint-disable-next-line react-hooks/purity -- recomputed only when the inputs change; wall-clock is an input
      nowMs: Date.now(),
      timeZone: resolveFestivalTimeZone(data.festival),
      festivalOver: isWrapUnlocked(data.festival),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lineupDays follows lineup
  }, [data, lineup, deferredQuery, stages]);

  // Sits in the list header, under the empty state, so it never hides below hundreds of rows.
  return (
    <View style={styles.addSection}>
      <Button
        label="Add a set I caught"
        variant={onlyAction ? 'primary' : 'secondary'}
        accessibilityState={{ expanded: adding }}
        onPress={() => setAdding((v) => !v)}
      />
      {adding ? (
        <View style={styles.addBody}>
          <TextField
            inputRef={inputRef}
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Search the lineup"
            placeholderTextColor={t.colors.text.muted}
            accessibilityLabel="Search the lineup"
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            returnKeyType="search"
            autoFocus
          />
          <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Your picks are already in the list.
          </Text>
          {!query.trim() && (isCurrent || detail) && !detailError ? (
            <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {lineup.length === 0
                ? 'No lineup is published yet.'
                : 'Type an artist or stage to find sets that have already played.'}
            </Text>
          ) : null}
          {detailError ? (
            <LoadErrorState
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
          {query.trim() && !detailError && results.length === 0 && (isCurrent || detail) ? (
            <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`No sets match "${query.trim()}".`}
            </Text>
          ) : null}
          {truncated ? (
            <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`Showing the first ${results.length}. Keep typing to narrow.`}
            </Text>
          ) : null}
          <Text accessibilityLiveRegion="polite" style={styles.srOnly}>
            {query.trim() && !detailError && (isCurrent || detail)
              ? results.length === 0
                ? 'No sets match'
                : `${results.length} ${results.length === 1 ? 'set' : 'sets'}`
              : ''}
          </Text>
          {results.map((set) => {
            const artist = artistDisplayName(set, b2bSeparator);
            const dayLabel =
              set.dayIndex == null ? COPY.tba.time : caughtDayLabel(lineupDays[set.dayIndex], set.dayIndex);
            const meta = [stageName(set.stageId), dayLabel, set.startTime ? formatTime(set.startTime) : null]
              .filter(Boolean)
              .join(' · ');
            return (
              <View key={set.id} style={[styles.result, largeText && styles.resultStacked]}>
                <View style={styles.rowText}>
                  <BilledName name={artist} separator={b2bSeparator} textStyle={styles.artist} />
                  {meta ? (
                    <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {meta}
                    </Text>
                  ) : null}
                </View>
                <Button
                  label="Add"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel={`Add ${artist}`}
                  onPress={() => {
                    mark(set.id, true, '', caughtSetFromLineup(set, stageName(set.stageId), b2bSeparator));
                    useUIStore.getState().showToast(`Added ${artist} to ${dayLabel}`, { kind: 'success' });
                    setQuery('');
                    focusNode(inputRef.current);
                  }}
                />
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.colors.bg.primary },
  content: { padding: t.spacing[4], gap: t.spacing[2] },
  top: { gap: t.spacing[1], marginBottom: t.spacing[2] },
  subtitle: { ...typeStyle('body'), color: t.colors.text.secondary },
  dayHeader: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
    marginTop: t.spacing[3],
    marginBottom: t.spacing[1],
  },
  row: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    marginBottom: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[2] },
  rowHeadStacked: { flexDirection: 'column', alignItems: 'stretch' },
  rowText: { flex: 1, gap: 2 },
  artist: { ...typeStyle('body'), color: t.colors.text.primary },
  artistMissed: { color: t.colors.text.secondary },
  meta: { ...typeStyle('caption'), color: t.colors.text.secondary },
  tag: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: t.radii.pill,
    paddingHorizontal: t.spacing[2],
  },
  addSection: { marginTop: t.spacing[4], gap: t.spacing[2] },
  addBody: { gap: t.spacing[2] },
  input: {
    backgroundColor: t.colors.bg.card,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    marginBottom: 0,
  },
  stale: { gap: t.spacing[2], alignItems: 'flex-start' },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  result: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  resultStacked: { flexDirection: 'column', alignItems: 'stretch' },
}));
