import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useReducedMotion } from 'motion/react';
import { fetchWrap, isApiClientError, markCaught } from '@festie/shared/services';
import { useFestival, useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import type { WrapCaughtSet, WrapResponse } from '@festie/shared/types';
import { COPY, WRAP_STATE_COPY } from '@festie/shared/constants';
import { festivalLoadState, formatTime, isWrapUnlocked, isWrapUpcoming, selectSetsToRate } from '@festie/shared/utils';
import { dayOfStart } from '@festie/shared/utils/calendarDays';
import { caughtDayLabel } from '@festie/shared/utils/caught';
import { Archive, Music } from 'lucide-react';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import Picture from '../components/ui/Picture';
import FestivalLoadError from '../components/features/FestivalLoadError';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';
import RatingButtons from '../components/features/RatingButtons';
import SeenToggle from '../components/features/SeenToggle';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { loadErrorMessage } from '../components/crew/loadErrorMessage';
import { useToast } from '../lib/toastContext';
import { useRouteFestivalId } from '../hooks/useRouteFestivalId';
import { useStageColor } from '../hooks/useStageColor';
import { ArtistNameButton } from '../components/features/ArtistName';

const ADVANCE_DELAY_MS = 300;
const RATE_TITLE = 'Rate your night';

const listLinkClass =
  'inline-flex min-h-11 items-center text-sm font-semibold text-accent-aqua underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

const outlineLinkClass =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-accent-aqua px-5 text-sm font-semibold text-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

const linkClass =
  'inline-flex min-h-11 items-center justify-center rounded-full bg-accent-aqua px-5 text-sm font-semibold text-[var(--text-on-light-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

export default function RatePage() {
  return (
    <RenderErrorBoundary name="rate">
      <RatePageInner />
    </RenderErrorBoundary>
  );
}

function RateSkeleton() {
  return (
    <SkeletonGroup className="max-w-[480px] mx-auto w-full space-y-3">
      <Skeleton variant="card" />
    </SkeletonGroup>
  );
}

function RatePageInner() {
  const search = useSearch({ from: '/rate' });
  const festivalId = useRouteFestivalId(search.festival);
  const loadState = useFestivalStore((s) => festivalLoadState(s));
  const navigate = useNavigate();
  if (!festivalId) {
    if (loadState === 'error') return <FestivalLoadError />;
    if (loadState === 'loading') return <RateSkeleton />;
    return (
      <EmptyState
        headingLevel={1}
        icon={<Music className="w-9 h-9" aria-hidden="true" />}
        title="Nothing to rate right now"
        description="Sets you picked show up here after they end."
        cta={{ label: COPY.festivalLoad.noneCta, onClick: () => void navigate({ to: '/' }) }}
      />
    );
  }
  return <RateFlow key={festivalId} festivalId={festivalId} />;
}

function RateFlow({ festivalId }: { festivalId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const archived = useFestivalArchivedById(festivalId);
  const reduceMotion = useReducedMotion();
  const [queue, setQueue] = useState<WrapCaughtSet[] | null>(null);
  const [index, setIndex] = useState(0);
  // Per set, so Back to a set already marked shows its saved state and rating buttons.
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState('');
  const [ratedIds, setRatedIds] = useState<Record<string, true>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const artistRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const ratingRef = useRef<HTMLDivElement>(null);
  const focusRating = useRef(false);
  const userId = useAuthStore((s) => s.user?.id);
  const { toastError } = useToast();
  const { getStageColor: getStageColorRaw } = useFestival();
  const getStageColor = useStageColor(getStageColorRaw);

  const { data, error, isLoading, isError, refetch } = useQuery<WrapResponse>({
    queryKey: ['wrap', festivalId],
    queryFn: () => fetchWrap(festivalId),
  });

  // Freeze the list on first load so a rated set does not vanish from under the user mid-flow.
  useEffect(() => {
    if (!data || queue !== null) return;
    const sets = selectSetsToRate([...data.planned, ...(data.caughtExtra ?? [])], data.festival);
    setQueue(sets);
    setSeen(Object.fromEntries(sets.filter((s) => s.caught).map((s) => [s.setId, true])));
  }, [data, queue]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      void qc.invalidateQueries({ queryKey: ['wrap', festivalId] });
      void qc.invalidateQueries({ queryKey: ['ratings', festivalId] });
      void qc.invalidateQueries({ queryKey: ['crew-wrap'] });
    },
    [qc, festivalId],
  );

  const next = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setIndex((i) => i + 1), reduceMotion ? 0 : ADVANCE_DELAY_MS);
  }, [reduceMotion]);

  // Clearing the pending auto-advance keeps a quick Skip or Missed it from advancing twice.
  const advance = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setIndex((i) => i + 1);
  }, []);

  const back = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setIndex((i) => Math.max(i - 1, 0));
  }, []);

  // The rating buttons the user just pressed unmount on advance, so move focus to the new artist,
  // or to the heading of the finished view when the queue has ended.
  useEffect(() => {
    setStatus('');
    if (index > 0) (artistRef.current ?? doneRef.current)?.focus();
  }, [index]);

  // Pressing Saw it mounts the rating group; move focus into it so the new step is announced.
  const sawCurrent = !!queue && seen[queue[index]?.setId ?? ''] === true;
  useEffect(() => {
    if (!sawCurrent || !focusRating.current) return;
    focusRating.current = false;
    ratingRef.current?.querySelector('button')?.focus();
  }, [sawCurrent]);

  const mark = useCallback(
    (setId: string, caught: boolean) => {
      if (!userId) return;
      markCaught(setId, caught, userId).catch((e) => toastError(e, "Couldn't save that. Try again."));
    },
    [userId, toastError],
  );

  if (archived) {
    return (
      <div className="max-w-[480px] mx-auto w-full py-4">
        <EmptyState
          headingLevel={1}
          icon={<Archive className="w-9 h-9" aria-hidden="true" />}
          title="This festival is archived"
          description="Ratings are closed."
        />
        <div className="flex flex-wrap justify-center gap-3">
          <Link to="/wrap" search={{ festival: festivalId }} className={linkClass}>
            {COPY.wrap.open}
          </Link>
          <Link to="/caught" search={{ festival: festivalId }} className={outlineLinkClass}>
            See the full list
          </Link>
        </div>
      </div>
    );
  }
  if (isError) {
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
        title="Couldn't load your sets"
        description={loadErrorMessage(error, 'Something went wrong loading your sets.')}
        cta={{ label: 'Try again', onClick: () => refetch() }}
      />
    );
  }
  if (isLoading || !data || queue === null || archived === undefined) {
    return <RateSkeleton />;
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
  if (queue.length === 0) {
    const over = isWrapUnlocked(data.festival);
    return (
      <div className="max-w-[480px] mx-auto w-full py-4">
        <h1 className="text-lg font-bold text-text-primary">{RATE_TITLE}</h1>
        {/* Say which festival this is about, so an empty page is not mistaken for a missing one. */}
        <p className="text-sm text-text-secondary mt-1">{data.festival.name}</p>
        <EmptyState
          icon={<Music className="w-9 h-9" aria-hidden="true" />}
          title={over ? `Nothing to rate at ${data.festival.name}` : `Nothing to rate at ${data.festival.name} yet`}
          description={over ? 'Add the sets you saw.' : 'Sets you picked show up here after they end.'}
        />
        <div className="mt-4 flex justify-center">
          <Link to="/caught" search={{ festival: festivalId }} className={outlineLinkClass}>
            See the full list
          </Link>
        </div>
      </div>
    );
  }

  if (index >= queue.length) {
    const unlocked = isWrapUnlocked(data.festival);
    // A rating cleared after saving leaves the ratings cache, so count from it when it is there.
    const saved = qc.getQueryData<{ setId: string }[]>(['ratings', festivalId]);
    const ratedCount = queue.filter((q) => ratedIds[q.setId] && (!saved || saved.some((r) => r.setId === q.setId))).length;
    const allRated = ratedCount === queue.length;
    return (
      <div className="max-w-[480px] mx-auto w-full flex flex-col items-center gap-4 py-10 text-center">
        <Picture name="done" />
        <h1 ref={doneRef} tabIndex={-1} data-focus-sink className="text-xl font-bold text-text-primary">{ratedCount === 0 ? "That's everything for now" : allRated ? 'All rated' : `Nice work, ${ratedCount} rated`}</h1>
        <p className="text-sm text-text-secondary">
          {ratedCount > 0 ? `Thanks. Your ratings go into your ${COPY.wrap.name}.` : 'Rate any set from the full list whenever you like.'}
        </p>
        <Link to="/caught" search={{ festival: festivalId }} className={listLinkClass}>
          See the full list
        </Link>
        {unlocked ? (
          <Link to="/wrap" search={{ festival: festivalId }} className={linkClass}>
            {COPY.wrap.open}
          </Link>
        ) : (
          <Link to="/picks" className={linkClass}>
            Back to picks
          </Link>
        )}
      </div>
    );
  }

  const set = queue[index]!;
  const day = set.dayIndex === null ? undefined : data.festival.days[set.dayIndex];
  const dayLabel = set.dayIndex === null ? null : caughtDayLabel(day && dayOfStart(day, set.startTime), set.dayIndex);
  const meta = [set.stageName, dayLabel, set.startTime ? formatTime(set.startTime) : null].filter(Boolean).join(' · ');

  return (
    <div className="max-w-[480px] mx-auto w-full py-4">
      <h1 className="text-lg font-bold text-text-primary">{RATE_TITLE}</h1>
      <p className="text-sm text-text-secondary mt-1">
        {data.festival.name} ·{' '}
        <span className="whitespace-nowrap">
          {index + 1} of {queue.length}
        </span>
      </p>
      <p className="sr-only" role="status">
        {status}
      </p>
      <div
        role="progressbar"
        aria-label="Rating progress"
        aria-valuemin={1}
        aria-valuemax={queue.length}
        aria-valuenow={index + 1}
        aria-valuetext={`${index + 1} of ${queue.length}`}
        className="mt-2 h-1 w-full overflow-hidden rounded-full bg-border"
      >
        <div
          data-testid="rate-progress-fill"
          className="h-full rounded-full forced-colors:bg-[Highlight]!"
          style={{
            width: `${((index + 1) / queue.length) * 100}%`,
            backgroundColor: set.stageId ? getStageColor(set.stageId) : 'var(--color-text-muted)',
          }}
        />
      </div>
      <div className="mt-4 rounded-lg border border-border bg-bg-card p-5 text-center">
        <h2 ref={artistRef} tabIndex={-1} data-focus-sink className="type-display-lg text-text-primary break-words">
          <ArtistNameButton name={set.artist || 'Unknown artist'} />
        </h2>
        {meta && <div className="mt-1 text-sm text-text-secondary">{meta}</div>}
        <div className="mt-5 flex justify-center">
          <SeenToggle
            value={seen[set.setId] ?? null}
            onChange={(saw) => {
              mark(set.setId, saw);
              if (saw) focusRating.current = true;
              setSeen((prev) => ({ ...prev, [set.setId]: saw }));
              if (!saw) advance();
            }}
          />
        </div>
        {seen[set.setId] === true && (
          // Capture phase: a click that clears the rating must cancel the pending advance before it fires.
          <div ref={ratingRef} className="mt-4" onClickCapture={() => timer.current && clearTimeout(timer.current)}>
            <RatingButtons
              key={set.setId}
              setId={set.setId}
              festivalId={festivalId}
              showMemory={false}
              onRated={() => {
                setRatedIds((prev) => ({ ...prev, [set.setId]: true }));
                setStatus('Saved, next set');
                mark(set.setId, true);
                next();
              }}
            />
          </div>
        )}
      </div>
      <div className="mt-4 flex justify-between gap-2">
        {index > 0 && (
          <Button type="button" variant="ghost" onClick={back} className="min-h-11 border-border">
            Back
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={advance} className="ml-auto min-h-11 border-border">
          Skip
        </Button>
      </div>
      <div className="mt-2 flex justify-center">
        <Link to="/caught" search={{ festival: festivalId }} className={listLinkClass}>
          See the full list
        </Link>
      </div>
    </div>
  );
}
