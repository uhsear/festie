import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { api, fetchWrap, isApiClientError, markCaught } from '@festie/shared/services';
import { COPY, WRAP_STATE_COPY } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
// Their own paths: the route tests mock the barrel.
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { FestivalDay, FestivalSet, Stage, WrapResponse } from '@festie/shared/types';
import {
  applyCaughtMark,
  archivedCountLine,
  archivedMark,
  buildCaughtChecklist,
  CAUGHT_COPY,
  caughtDayLabel,
  caughtSetFromLineup,
  findSetsToAdd,
  festivalLoadState,
  isWrapUnlocked,
  isWrapUpcoming,
  lineupFromDays,
  undoCaughtMark,
  wrapRow,
} from '@festie/shared/utils';
import type { ChecklistRow } from '@festie/shared/utils/caught';
import {
  billedTarget,
  CAUGHT_PAGE_COPY,
  caughtCountLine,
  caughtRowWords,
  dayOpensFirst,
  ratingPillLabel,
  startDayLabel,
} from '@festie/shared/utils/caughtRows';
import { setRowWords } from '@festie/shared/utils/dayRows';
import { Plus } from 'lucide-react';
import PlainRow from '../components/day/PlainRow';
import BackLink from '../components/ui/BackLink';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import FoldHeading from '../components/ui/FoldHeading';
import Input from '../components/ui/Input';
import Notice from '../components/ui/Notice';
import FestivalLoadError from '../components/features/FestivalLoadError';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';
import RatingButtons from '../components/features/RatingButtons';
import SeenToggle from '../components/features/SeenToggle';
import { loadErrorMessage } from '../components/crew/loadErrorMessage';
import { OfflineSign } from '../lib/conceptIcons';
import { RATING_META } from '../lib/ratingIcon';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { useToast } from '../lib/toastContext';
import { useRepeatTap } from '../hooks/useRepeatTap';
import { useRouteFestivalId } from '../hooks/useRouteFestivalId';

interface FestivalDetail {
  b2bSeparator?: string;
  stages?: Stage[];
  days: Array<FestivalDay & { sets?: FestivalSet[] }>;
}

const PAGE = 'mx-auto flex w-full max-w-[640px] flex-1 flex-col pb-4';

export default function CaughtPage() {
  return (
    <RenderErrorBoundary name="caught">
      <CaughtPageInner />
    </RenderErrorBoundary>
  );
}

function CaughtPageInner() {
  const search = useSearch({ from: '/caught' });
  const festivalId = useRouteFestivalId(search.festival);
  const loadState = useFestivalStore((s) => festivalLoadState(s));
  const navigate = useNavigate();
  if (!festivalId) {
    if (loadState === 'error') return <FestivalLoadError headingLevel={1} />;
    if (loadState === 'loading') return <CaughtSkeleton />;
    return (
      <EmptyState
        headingLevel={1}
        illustration="lineup"
        title={COPY.festivalLoad.noneTitle}
        description={COPY.festivalLoad.noneBody}
        cta={{ label: COPY.festivalLoad.noneCta, onClick: () => void navigate({ to: '/' }) }}
      />
    );
  }
  return <CaughtList key={festivalId} festivalId={festivalId} />;
}

function CaughtSkeleton() {
  return (
    <div className={PAGE}>
      <h1 className="type-heading mb-4 text-text-primary">{CAUGHT_COPY.title}</h1>
      <SkeletonGroup>
        <Skeleton variant="card" />
      </SkeletonGroup>
    </div>
  );
}

function CaughtList({ festivalId }: { festivalId: string }) {
  const qc = useQueryClient();
  // The server refuses marks and ratings once the festival is archived, so the rows become plain text.
  const archived = useFestivalArchivedById(festivalId);
  const userId = useAuthStore((s) => s.user?.id);
  const { toast, toastError } = useToast();
  const navigate = useNavigate();
  const isRepeatTap = useRepeatTap();
  const [announcement, setAnnouncement] = useState('');
  const [adding, setAdding] = useState(false);
  // What the person opened or closed. A day without an entry keeps the way it started.
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const isCurrent = useFestivalStore((s) => s.currentFestival?.id === festivalId);
  const b2bSeparator = useFestivalStore((s) => (s.currentFestival?.id === festivalId ? s.currentFestival.b2bSeparator : undefined));
  const storeSets = useFestivalStore((s) => s.sets);
  const storeStages = useFestivalStore((s) => s.stages);
  // The lineup in hand. A set of another festival has no sheet here, so its row opens the artist.
  const lineup = useMemo(() => new Map(isCurrent ? storeSets.map((s) => [s.id, s]) : []), [isCurrent, storeSets]);
  const colors = useMemo(() => new Map(isCurrent ? storeStages.map((s) => [s.id, s.color]) : []), [isCurrent, storeStages]);

  const { data, error, isLoading, isError, isFetching, refetch } = useQuery<WrapResponse>({
    queryKey: ['wrap', festivalId],
    queryFn: () => fetchWrap(festivalId),
  });

  useEffect(
    () => () => {
      void qc.invalidateQueries({ queryKey: ['wrap', festivalId] });
      void qc.invalidateQueries({ queryKey: ['ratings', festivalId] });
    },
    [qc, festivalId],
  );

  const apply = useCallback(
    (setId: string, next: boolean | null, message: string, added?: ReturnType<typeof caughtSetFromLineup>, onSaved?: () => void) => {
      if (!userId) return;
      const list = ['wrap', festivalId];
      const before = wrapRow(qc.getQueryData<WrapResponse>(list), setId);
      // A list that is on its way holds the old mark. A mark needs a list on the page, so this never stops the first load.
      void qc.cancelQueries({ queryKey: list });
      qc.setQueryData<WrapResponse>(list, (w) => w && applyCaughtMark(w, setId, next, added));
      // Add and Remove show a toast with its own live region, so they pass '' to avoid a double announcement.
      if (message) setAnnouncement(message);
      // They show it from onSaved, so a refused mark says only that it was not saved.
      markCaught(setId, next, userId).then(onSaved).catch((e) => {
        // Not left to the new list, because the next mark or rating stops that one.
        qc.setQueryData<WrapResponse>(list, (w) => w && undoCaughtMark(w, setId, next, before));
        void qc.invalidateQueries({ queryKey: list });
        toastError(e, "Couldn't save that. Try again.");
      });
    },
    [qc, festivalId, userId, toastError],
  );

  const checklist = useMemo(() => (data ? buildCaughtChecklist(data) : null), [data]);

  // Remove unmounts the focused button; land on the day, or on the title or the add button when the day is gone.
  // Only once the list is drawn again: a day that is about to go takes the focus with it.
  const removedFrom = useRef<string | null>(null);
  useEffect(() => {
    const dayKey = removedFrom.current;
    if (dayKey === null) return;
    removedFrom.current = null;
    [`caught-day-${dayKey}`, 'caught-heading', 'caught-add'].map((id) => document.getElementById(id)).find(Boolean)?.focus();
  }, [checklist]);

  // A retry keeps isError true until it settles, so show the loading state while it runs.
  // With data in hand a failed refetch keeps the list and shows a stale banner instead (below).
  if (isError && !isFetching && !data) {
    if (isApiClientError(error) && error.status === 404) {
      return (
        <EmptyState
          headingLevel={1}
          illustration="notFound"
          title={WRAP_STATE_COPY.notFound.title}
          description={WRAP_STATE_COPY.notFound.description}
          cta={{ label: COPY.festivalLoad.noneCta, onClick: () => void navigate({ to: '/' }) }}
        />
      );
    }
    return (
      <EmptyState
        headingLevel={1}
        illustration="loadError"
        title={CAUGHT_COPY.loadErrorTitle}
        description={loadErrorMessage(error, COPY.festivalLoad.errorBody)}
        cta={{ label: 'Try again', onClick: () => refetch() }}
      />
    );
  }
  if (isLoading || !data || !checklist || archived === undefined) {
    return <CaughtSkeleton />;
  }

  const browse = { label: CAUGHT_PAGE_COPY.browse, onClick: () => void navigate({ to: '/' }) };

  if (isWrapUpcoming(data.festival)) {
    return (
      <EmptyState
        headingLevel={1}
        illustration="lineup"
        title={WRAP_STATE_COPY.notStarted.title}
        description={CAUGHT_PAGE_COPY.empty.text}
        cta={browse}
      />
    );
  }

  const countLine = archived ? archivedCountLine(checklist) : caughtCountLine(checklist.counts);
  const isEmpty = checklist.days.length === 0;
  const over = isWrapUnlocked(data.festival);

  const addButton = (
    <Button
      id="caught-add"
      type="button"
      // On a finished festival with nothing in the list it is the only way on, so it is the filled one.
      variant={isEmpty && over ? 'primary' : 'quiet'}
      size={isEmpty ? 'lg' : 'md'}
      icon={<Plus aria-hidden="true" />}
      aria-label={CAUGHT_PAGE_COPY.addField}
      aria-expanded={adding}
      aria-controls="caught-add-panel"
      onClick={() => setAdding((v) => !v)}
    >
      {CAUGHT_PAGE_COPY.add}
    </Button>
  );
  const addPanel = !archived && adding && <AddPanel festivalId={festivalId} data={data} onAdd={apply} />;
  const stale = isError && (
    <Notice
      role="status"
      data-testid="caught-stale"
      tone="wait"
      sign={OfflineSign}
      text={CAUGHT_COPY.staleBanner}
      action={
        <Button type="button" variant="quiet" onClick={() => refetch()} isLoading={isFetching}>
          {COPY.festivalLoad.retry}
        </Button>
      }
      className="mt-4"
    />
  );

  if (isEmpty) {
    return (
      <div className={PAGE}>
        <BackLink to="/picks">Back to picks</BackLink>
        {stale}
        <div className="flex flex-1 flex-col justify-center-safe">
          <EmptyState
            headingLevel={1}
            illustration="lineup"
            title={archived ? 'Nothing marked' : CAUGHT_PAGE_COPY.empty.title}
            description={
              archived
                ? "You didn't pick or mark any sets at this festival."
                : over
                  ? 'Add a set you caught.'
                  : CAUGHT_PAGE_COPY.empty.text
            }
            cta={archived || over ? undefined : browse}
          />
          {!archived && <div className="flex justify-center">{addButton}</div>}
          {addPanel}
        </div>
      </div>
    );
  }

  const rowEnd = (row: ChecklistRow, name: string, dayKey: string): ReactNode => {
    if (archived) return archivedMark(row);
    if (!row.started) return CAUGHT_PAGE_COPY.notPlayed;
    if (row.added) {
      return (
        <Button
          type="button"
          variant="quiet"
          aria-label={`Remove ${name}`}
          onClick={() => {
            removedFrom.current = dayKey;
            apply(row.setId, null, '', undefined, () => toast(`Removed ${name}`, 'success'));
          }}
        >
          Remove
        </Button>
      );
    }
    return (
      <SeenToggle
        name={name}
        value={row.caught}
        onChange={(next) =>
          row.caught === next
            ? apply(row.setId, null, `Removed mark for ${name}`)
            : apply(row.setId, next, `Marked ${name} as ${next ? 'seen' : 'missed'}`)
        }
      />
    );
  };

  return (
    // A second press clears a mark or a rating, so a double tap must count once.
    <div className={PAGE} onClickCapture={(e) => isRepeatTap(e) && e.stopPropagation()}>
      <BackLink to="/picks">Back to picks</BackLink>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_9rem]">
          <h1 id="caught-heading" tabIndex={-1} data-focus-sink className="type-heading text-text-primary">
            {CAUGHT_COPY.title}
          </h1>
          {!isCurrent && <p className="text-sm text-text-secondary">{data.festival.name}</p>}
          <p className="text-sm tabular-nums text-text-secondary" aria-live="polite">
            {countLine}
          </p>
        </div>
        {!archived && addButton}
      </div>
      {stale}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      {addPanel}

      {checklist.days.map((day, i) => {
        const dayKey = String(day.dayIndex ?? 'tba');
        const open = folds[dayKey] ?? dayOpensFirst(checklist.days, i);
        return (
          <section key={dayKey} className="mt-6">
            <FoldHeading
              id={`caught-day-${dayKey}`}
              title={day.label}
              count={day.rows.length}
              open={open}
              controls={`caught-rows-${dayKey}`}
              onToggle={() => setFolds((f) => ({ ...f, [dayKey]: !open }))}
            />
            <ul id={`caught-rows-${dayKey}`} hidden={!open} className="mt-1">
              {open &&
                day.rows.map((row, r) => {
                  const words = caughtRowWords(row, data.festival.days);
                  const added = row.added && !archived;
                  return (
                    <li key={row.setId}>
                      <PlainRow
                        words={words}
                        stageColor={row.stageId ? colors.get(row.stageId) : null}
                        onOpen={openRow(row.artist, lineup.get(row.setId), b2bSeparator)}
                        first={r === 0}
                        end={rowEnd(row, words.name, dayKey)}
                        childrenSpoken={added ? CAUGHT_PAGE_COPY.added : undefined}
                      >
                        {added && CAUGHT_PAGE_COPY.added}
                      </PlainRow>
                      {!archived && row.started && (row.caught === true || row.added) && (
                        <RowRating
                          setId={row.setId}
                          festivalId={festivalId}
                          name={words.name}
                          rating={row.rating}
                          onRated={() => {
                            if (row.caught !== true) apply(row.setId, true, `Marked ${words.name} as seen`);
                          }}
                        />
                      )}
                    </li>
                  );
                })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/**
 * What a tap on a row opens: the set, when its lineup is loaded, else its artists. A missing artist opens nothing, so
 * there is no sheet for a made-up artist.
 */
function openRow(artist: string | null, set: FestivalSet | undefined, separator?: string): (() => void) | undefined {
  if (set) return () => useUIStore.getState().setDetailSet(set);
  return artist ? () => useArtistSheetStore.getState().open(billedTarget(artist, separator)) : undefined;
}

/** The rating of a set you saw: the five steps until one is chosen, then a pill with its word. A tap on the pill opens them again. */
function RowRating({
  setId,
  festivalId,
  name,
  rating,
  onRated,
}: {
  setId: string;
  festivalId: string;
  name: string;
  rating: number | null;
  onRated: () => void;
}) {
  const [picking, setPicking] = useState(rating === null);
  const box = useRef<HTMLDivElement>(null);
  const meta = rating === null ? undefined : RATING_META[rating];
  const steps = picking || !meta;

  // The button that was pressed is gone, so the focus goes to what took its place.
  useEffect(() => {
    if (document.activeElement !== document.body || !box.current?.dataset.pressed) return;
    (box.current.querySelector<HTMLElement>('[aria-pressed="true"]') ?? box.current.querySelector('button'))?.focus();
  }, [steps]);

  return (
    <div ref={box} onClickCapture={(e) => (e.currentTarget.dataset.pressed = 'yes')} className="pb-3 pl-4">
      <div
        key={String(steps)}
        className="flex max-w-[360px] transition-[opacity,translate] duration-(--duration-fast) ease-(--ease-out) starting:-translate-y-1 starting:opacity-0"
      >
        {steps ? (
          <div className="flex-1 pt-1">
            <RatingButtons
              setId={setId}
              festivalId={festivalId}
              name={name}
              listed={rating}
              showMemory={false}
              showCaption={false}
              showSummary={false}
              onRated={() => {
                setPicking(false);
                onRated();
              }}
            />
          </div>
        ) : (
          <Button type="button" variant="quiet" icon={<meta.Icon aria-hidden="true" />} aria-label={ratingPillLabel(name, meta.label)} onClick={() => setPicking(true)}>
            {meta.label}
          </Button>
        )}
      </div>
    </div>
  );
}

function AddPanel({
  festivalId,
  data,
  onAdd,
}: {
  festivalId: string;
  data: WrapResponse;
  onAdd: (
    setId: string,
    next: boolean | null,
    message: string,
    added: ReturnType<typeof caughtSetFromLineup>,
    onSaved: () => void,
  ) => void;
}) {
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const storeSets = useFestivalStore((s) => s.sets);
  const storeDays = useFestivalStore((s) => s.days);
  const storeStages = useFestivalStore((s) => s.stages);
  const [query, setQuery] = useState('');
  const { toast } = useToast();
  const isCurrent = festivalId === currentFestival?.id;

  const detail = useQuery<FestivalDetail>({
    queryKey: ['festival-detail', festivalId],
    queryFn: () => api.get<FestivalDetail>(`/festivals/${festivalId}`),
    enabled: !isCurrent,
  });

  const focusField = () => document.getElementById('caught-search')?.focus();
  useEffect(focusField, []);

  const source = useMemo(() => {
    if (isCurrent) {
      return { lineup: storeSets, days: storeDays, stages: storeStages, b2b: currentFestival?.b2bSeparator };
    }
    if (!detail.data) return null;
    return {
      lineup: lineupFromDays(detail.data.days),
      days: detail.data.days as FestivalDay[],
      stages: detail.data.stages ?? [],
      b2b: detail.data.b2bSeparator,
    };
  }, [isCurrent, storeSets, storeDays, storeStages, currentFestival?.b2bSeparator, detail.data]);

  const { sets: results, truncated } = useMemo(() => {
    if (!source) return { sets: [], truncated: false };
    return findSetsToAdd({
      wrap: data,
      lineup: source.lineup,
      days: source.days,
      query,
      stages: source.stages,
      nowMs: Date.now(),
    });
  }, [source, data, query]);

  // The heading that the set goes under: the festival day, also after midnight.
  const listDay = (set: FestivalSet) =>
    set.dayIndex == null ? COPY.tba.time : caughtDayLabel(data.festival.days[set.dayIndex], set.dayIndex);
  const asked = query.trim();

  return (
    <div id="caught-add-panel" className="mt-4">
      <Input
        id="caught-search"
        type="search"
        variant="search"
        label={CAUGHT_PAGE_COPY.addField}
        value={query}
        placeholder={CAUGHT_PAGE_COPY.addHint}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      {!asked && source?.lineup.length === 0 && <p className="mt-3 text-sm text-text-secondary">No lineup is published yet.</p>}
      {detail.isError && (
        <EmptyState
          compact
          title="Couldn't load the lineup"
          description={loadErrorMessage(detail.error, COPY.festivalLoad.errorBody)}
          cta={{ label: 'Try again', onClick: () => void detail.refetch() }}
        />
      )}
      {detail.isLoading && (
        <SkeletonGroup className="mt-3">
          <Skeleton variant="card" />
        </SkeletonGroup>
      )}
      <p className="sr-only" aria-live="polite">
        {asked && source ? (results.length === 0 ? 'No sets match' : `${results.length} ${results.length === 1 ? 'set' : 'sets'}`) : ''}
      </p>
      {asked && source && results.length === 0 && (
        <p className="mt-3 text-sm text-text-secondary wrap-anywhere">
          No sets match &quot;{asked}&quot;. {CAUGHT_PAGE_COPY.alreadyIn}
        </p>
      )}
      {truncated && <p className="mt-3 text-sm text-text-secondary">Showing the first {results.length}. Keep typing to narrow.</p>}
      {results.length > 0 && source && (
        <ul className="mt-2">
          {results.map((set, i) => {
            const stage = source.stages.find((s) => s.id === set.stageId);
            const added = caughtSetFromLineup(set, stage?.name ?? null, source.b2b);
            const name = added.artist || CAUGHT_COPY.unknownArtist;
            return (
              <li key={set.id}>
                <PlainRow
                  words={setRowWords(set, { stageName: stage?.name, separator: source.b2b, day: startDayLabel(set, data.festival.days) })}
                  stageColor={stage?.color}
                  first={i === 0}
                  onOpen={openRow(added.artist, isCurrent ? set : undefined, source.b2b)}
                  end={
                    <Button
                      type="button"
                      variant="quiet"
                      icon={<Plus aria-hidden="true" />}
                      aria-label={`Add ${name}`}
                      onClick={() => {
                        onAdd(set.id, true, '', added, () => toast(`Added ${name} to ${listDay(set)}`, 'success'));
                        setQuery('');
                        focusField();
                      }}
                    >
                      Add
                    </Button>
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
