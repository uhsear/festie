import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { api, fetchWrap, isApiClientError, markCaught } from '@festie/shared/services';
import { COPY, WRAP_STATE_COPY } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import type { FestivalDay, FestivalSet, Stage } from '@festie/shared/types';
import type { WrapResponse } from '@festie/shared/types';
import {
  applyCaughtMark,
  archivedCountLine,
  archivedMark,
  billedNameSegments,
  buildCaughtChecklist,
  CAUGHT_COPY,
  caughtDayLabel,
  caughtSetFromLineup,
  checklistCountLine,
  findSetsToAdd,
  formatTime,
  festivalLoadState,
  isWrapUnlocked,
  isWrapUpcoming,
  lineupFromDays,
} from '@festie/shared/utils';
import { dayOfStart } from '@festie/shared/utils/calendarDays';
import { Music } from 'lucide-react';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import FestivalLoadError from '../components/features/FestivalLoadError';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';
import RatingButtons from '../components/features/RatingButtons';
import SeenToggle from '../components/features/SeenToggle';
import { loadErrorMessage } from '../components/crew/loadErrorMessage';
import { cn } from '../lib/utils';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { useToast } from '../lib/toastContext';
import { useRouteFestivalId } from '../hooks/useRouteFestivalId';
import React from 'react';
import { ArtistNameButton } from '../components/features/ArtistName';

interface FestivalDetail {
  b2bSeparator?: string;
  stages?: Stage[];
  days: Array<FestivalDay & { sets?: FestivalSet[] }>;
}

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
        icon={<Music className="w-9 h-9" aria-hidden="true" />}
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
    <div className="max-w-[560px] mx-auto w-full space-y-3 py-4">
      <h1 className="sr-only">What you caught</h1>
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
  const [announcement, setAnnouncement] = useState('');
  const b2bSeparator = useFestivalStore((s) => (s.currentFestival?.id === festivalId ? s.currentFestival.b2bSeparator : undefined));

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
      qc.setQueryData<WrapResponse>(['wrap', festivalId], (w) => w && applyCaughtMark(w, setId, next, added));
      // Add and Remove show a toast with its own live region, so they pass '' to avoid a double announcement.
      if (message) setAnnouncement(message);
      // They show it from onSaved, so a refused mark says only that it was not saved.
      markCaught(setId, next, userId).then(onSaved).catch((e) => {
        void qc.invalidateQueries({ queryKey: ['wrap', festivalId] });
        toastError(e, "Couldn't save that. Try again.");
      });
    },
    [qc, festivalId, userId, toastError],
  );

  const checklist = useMemo(() => (data ? buildCaughtChecklist(data) : null), [data]);

  // Remove unmounts the focused button; land on the day heading, or the page heading when the day is gone.
  const focusAfterRemove = useCallback((dayKey: string) => {
    requestAnimationFrame(() => {
      (document.getElementById(`caught-day-${dayKey}`) ?? document.getElementById('caught-heading'))?.focus();
    });
  }, []);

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
    return (
      <CaughtSkeleton />
    );
  }

  if (isWrapUpcoming(data.festival)) {
    return (
      <EmptyState
        headingLevel={1}
        icon={<Music className="w-9 h-9" aria-hidden="true" />}
        title={WRAP_STATE_COPY.notStarted.title}
        description={WRAP_STATE_COPY.notStarted.description}
        cta={{ label: COPY.festivalLoad.noneCta, onClick: () => void navigate({ to: '/' }) }}
      />
    );
  }

  const countLine = archived ? archivedCountLine(checklist) : checklistCountLine(checklist.counts);
  const isEmpty = checklist.days.length === 0;
  // Only several days have something to put beside each other; one day alone would stretch.
  const multiDay = checklist.days.length > 1;

  return (
    <div className={cn('max-w-[560px] mx-auto w-full py-4', multiDay && 'lg:max-w-6xl')}>
      <h1 id="caught-heading" tabIndex={-1} data-focus-sink className="text-lg font-bold text-text-primary">
        {CAUGHT_COPY.title}
      </h1>
      <p className="text-sm text-text-secondary mt-1">{data.festival.name}</p>
      <p className="text-xs text-text-secondary mt-1" aria-live="polite">
        {countLine}
      </p>
      {isError && (
        <div className="mt-2 flex max-w-[560px] flex-wrap items-center gap-2" role="status" data-testid="caught-stale">
          <p className="text-xs text-text-secondary">{CAUGHT_COPY.staleBanner}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => refetch()} isLoading={isFetching}>
            {COPY.festivalLoad.retry}
          </Button>
        </div>
      )}
      {/* The hint and the shortcut describe rows, so they wait for a row. */}
      {!isEmpty && !archived && <p className="text-xs text-text-secondary mt-1">{CAUGHT_COPY.rateHint}</p>}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>

      {isEmpty && (
        <EmptyState
          icon={<Music className="w-9 h-9" aria-hidden="true" />}
          title={archived ? 'Nothing marked' : 'Nothing to check off yet'}
          description={
            archived
              ? "You didn't pick or mark any sets at this festival."
              : isWrapUnlocked(data.festival)
                ? 'Add a set you caught.'
                : 'Pick sets from the lineup, or add a set you caught.'
          }
        />
      )}

      {/* Under the count line, as on mobile, so Add never hides below hundreds of rows. */}
      {!archived && <AddSet festivalId={festivalId} data={data} onAdd={apply} onlyAction={isEmpty} />}

      <div className={cn(multiDay && 'page-panes lg:mt-5')}>
        {checklist.days.map((day) => {
          const dayKey = String(day.dayIndex ?? 'tba');
          return (
            <section key={dayKey} className={cn('mt-5', multiDay && 'lg:mt-0')}>
              <h2 id={`caught-day-${dayKey}`} tabIndex={-1} data-focus-sink className="text-sm font-bold text-text-primary mb-2">
                {day.label}
              </h2>
              <ul className="rounded-lg border border-border bg-bg-card divide-y divide-border">
                {day.rows.map((row) => {
                  const name = row.artist || CAUGHT_COPY.unknownArtist;
                  const meta = [row.stageName, row.startTime ? formatTime(row.startTime) : null]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <li key={row.setId} className="p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="min-w-0 flex-[1_1_10rem]">
                          <div className="break-words [overflow-wrap:anywhere] font-semibold text-text-primary">
                            <BilledName name={row.artist} separator={b2bSeparator} />
                            {row.added && !archived && (
                              <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-text-secondary">
                                Added
                              </span>
                            )}
                          </div>
                          {meta && <div className="text-xs text-text-secondary">{meta}</div>}
                        </div>
                        {archived && <span className="text-xs text-text-secondary">{archivedMark(row)}</span>}
                        {!archived && !row.started && <span className="text-xs text-text-secondary">Not played yet</span>}
                        {!archived && row.started && row.added && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${name}`}
                            onClick={() => {
                              apply(row.setId, null, '', undefined, () => toast(`Removed ${name}`, 'success'));
                              focusAfterRemove(dayKey);
                            }}
                          >
                            Remove
                          </Button>
                        )}
                        {!archived && row.started && !row.added && (
                          <SeenToggle
                            name={name}
                            value={row.caught}
                            onChange={(next) =>
                              row.caught === next
                                ? apply(row.setId, null, `Removed mark for ${name}`)
                                : apply(row.setId, next, `Marked ${name} as ${next ? 'seen' : 'missed'}`)
                            }
                          />
                        )}
                      </div>
                      {!archived && row.started && (row.caught === true || row.added) && (
                        <div className="mt-2">
                          <RatingButtons
                            setId={row.setId}
                            festivalId={festivalId}
                            name={name}
                            compact
                            showMemory={false}
                            showCaption={false}
                            onRated={() => {
                              if (row.caught !== true) apply(row.setId, true, `Marked ${name} as seen`);
                            }}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A caught row's name: each B2B artist opens its own sheet; a missing artist is plain text, not a made-up artist. */
function BilledName({ name, separator }: { name: string | null | undefined; separator?: string }) {
  if (!name) return <>{CAUGHT_COPY.unknownArtist}</>;
  const sep = separator || 'b2b';
  return (
    <>
      {billedNameSegments(name, separator).map((seg, i) => (
        <React.Fragment key={`${seg.label}-${i}`}>
          {i > 0 && ` ${sep} `}
          <ArtistNameButton target={seg.target}>{seg.label}</ArtistNameButton>
        </React.Fragment>
      ))}
    </>
  );
}

function AddSet({
  festivalId,
  data,
  onAdd,
  onlyAction,
}: {
  festivalId: string;
  data: WrapResponse;
  onlyAction: boolean;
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const isCurrent = festivalId === currentFestival?.id;

  const detail = useQuery<FestivalDetail>({
    queryKey: ['festival-detail', festivalId],
    queryFn: () => api.get<FestivalDetail>(`/festivals/${festivalId}`),
    enabled: open && !isCurrent,
  });

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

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

  const stageName = (set: FestivalSet) => source?.stages.find((s) => s.id === set.stageId)?.name ?? null;
  // The list groups by festival day; beside a start time it is the day the set starts on.
  const dayLabel = (set: FestivalSet, startTime?: string) => {
    if (set.dayIndex == null) return COPY.tba.time;
    const day = data.festival.days[set.dayIndex];
    return caughtDayLabel(day && dayOfStart(day, startTime), set.dayIndex);
  };

  return (
    <section className="mt-4">
      <div className={cn(onlyAction && 'flex justify-center')}>
        <Button
          type="button"
          variant={onlyAction ? 'primary' : 'secondary'}
          size="sm"
          aria-expanded={open}
          aria-controls="caught-add-panel"
          onClick={() => setOpen((v) => !v)}
        >
          Add a set I caught
        </Button>
      </div>
      {open && (
        <div id="caught-add-panel" className="mt-3 max-w-[560px]">
          <label htmlFor="caught-search" className="sr-only">
            Search the lineup
          </label>
          <input
            id="caught-search"
            ref={inputRef}
            type="search"
            value={query}
            placeholder="Search the lineup"
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-border-input bg-bg-card px-3 text-base text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
          />
          <p className="mt-1 text-xs text-text-secondary">Your picks are already in the list.</p>
          {!query.trim() && source && (
            <p className="mt-3 text-sm text-text-secondary">
              {source.lineup.length === 0
                ? 'No lineup is published yet.'
                : 'Type an artist or stage to find sets that have already played.'}
            </p>
          )}
          {detail.isError && (
            <div className="mt-3 text-sm text-text-secondary">
              <p>Couldn&apos;t load the lineup.</p>
              <Button type="button" variant="secondary" size="sm" onClick={() => detail.refetch()} className="mt-2">
                Try again
              </Button>
            </div>
          )}
          {detail.isLoading && (
            <SkeletonGroup className="mt-3">
              <Skeleton variant="card" />
            </SkeletonGroup>
          )}
          <p className="sr-only" aria-live="polite">
            {query.trim() && source ? (results.length === 0 ? 'No sets match' : `${results.length} ${results.length === 1 ? 'set' : 'sets'}`) : ''}
          </p>
          {query.trim() && source && results.length === 0 && (
            <p className="mt-3 text-sm text-text-secondary">No sets match &quot;{query.trim()}&quot;.</p>
          )}
          {truncated && (
            <p className="mt-3 text-xs text-text-secondary">
              Showing the first {results.length}. Keep typing to narrow.
            </p>
          )}
          {results.length > 0 && (
            <ul className="mt-3 rounded-lg border border-border bg-bg-card divide-y divide-border">
              {results.map((set) => {
                const label = caughtSetFromLineup(set, stageName(set), source?.b2b);
                const name = label.artist || CAUGHT_COPY.unknownArtist;
                const meta = [label.stageName, dayLabel(set, set.startTime), set.startTime ? formatTime(set.startTime) : null]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <li key={set.id} className="flex flex-wrap items-center gap-2 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="break-words [overflow-wrap:anywhere] font-semibold text-text-primary">
                        <BilledName name={label.artist} separator={source?.b2b} />
                      </div>
                      <div className="text-xs text-text-secondary">{meta}</div>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-label={`Add ${name}`}
                      onClick={() => {
                        onAdd(set.id, true, '', label, () => toast(`Added ${name} to ${dayLabel(set)}`, 'success'));
                        setQuery('');
                        inputRef.current?.focus();
                      }}
                    >
                      Add
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
