import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useReducedMotion } from 'motion/react';
import { fetchWrap, isApiClientError, markCaught } from '@festie/shared/services';
import { useFestival, useFestivalArchivedById } from '@festie/shared/hooks';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import type { WrapCaughtSet, WrapResponse } from '@festie/shared/types';
import { COPY, WRAP_STATE_COPY } from '@festie/shared/constants';
import { festivalLoadState, isWrapUnlocked, isWrapUpcoming, selectSetsToRate } from '@festie/shared/utils';
import { CAUGHT_PAGE_COPY, RATE_PAGE_COPY as COPY_RATE, ratedLine, rateWhen } from '@festie/shared/utils/caughtRows';
import ProgressLine from '../components/day/ProgressLine';
import BackLink from '../components/ui/BackLink';
import Button, { buttonClasses } from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import Picture from '../components/ui/Picture';
import StageName from '../components/ui/StageName';
import FestivalLoadError from '../components/features/FestivalLoadError';
import Skeleton, { SkeletonGroup } from '../components/ui/Skeleton';
import RatingButtons from '../components/features/RatingButtons';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { loadErrorMessage } from '../components/crew/loadErrorMessage';
import { useToast } from '../lib/toastContext';
import { STICKY_BAR_CONTROLS, stickyBarRef } from '../lib/stickyBar';
import { cn } from '../lib/utils';
import { useRepeatTap } from '../hooks/useRepeatTap';
import { useRouteFestivalId } from '../hooks/useRouteFestivalId';
import { useStageColor } from '../hooks/useStageColor';
import { ArtistNameButton } from '../components/features/ArtistName';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** How many steps of "Rate your night" are behind this entry, so Back in the browser goes back one step. */
    rateStep?: number;
  }
}

const ADVANCE_DELAY_MS = 300;
/** A press this soon after a step appears was aimed at the step before it (a double tap). */
const STEP_READ_MS = 400;
const PAGE = 'mx-auto flex w-full max-w-[640px] flex-1 flex-col pb-4';

/** One step: a set of the queue, asked whether you saw it or, with `five`, how it was. `at` = queue length is the end. */
interface Step {
  at: number;
  five: boolean;
}

interface Session {
  queue: WrapCaughtSet[];
  steps: Step[];
  seen: Record<string, boolean>;
  rated: Record<string, true>;
}

// The run survives a look at the full list, because Back comes to this page as a new mount.
const kept: { key: string; session: Session | null } = { key: '', session: null };

const stepInHistory = (): number => (window.history.state as { rateStep?: number } | null)?.rateStep ?? 0;

export default function RatePage() {
  return (
    <RenderErrorBoundary name="rate">
      <RatePageInner />
    </RenderErrorBoundary>
  );
}

function RateSkeleton() {
  return (
    <SkeletonGroup className={PAGE}>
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
        illustration="lineup"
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
  const isCurrent = useFestivalStore((s) => s.currentFestival?.id === festivalId);
  const reduceMotion = useReducedMotion();
  const userId = useAuthStore((s) => s.user?.id);
  const { toastError } = useToast();
  const { getStageColor: getStageColorRaw } = useFestival();
  const getStageColor = useStageColor(getStageColorRaw);

  const key = `${festivalId}/${userId}`;
  const [start] = useState(() => {
    const step = stepInHistory();
    const session = step > 0 && kept.key === key && kept.session && step < kept.session.steps.length ? kept.session : null;
    return { session, step: session ? step : 0, lost: session ? 0 : step };
  });
  const [queue, setQueue] = useState<WrapCaughtSet[] | null>(start.session?.queue ?? null);
  // Every step so far. `pos` is the one on screen; the ones after it are for Forward in the browser.
  const [steps, setSteps] = useState<Step[]>(start.session?.steps ?? [{ at: 0, five: false }]);
  const [pos, setPos] = useState(start.step);
  // Per set, so a set already answered shows its answer after Back.
  const [seen, setSeen] = useState<Record<string, boolean>>(start.session?.seen ?? {});
  const [ratedIds, setRatedIds] = useState<Record<string, true>>(start.session?.rated ?? {});
  const [status, setStatus] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const artistRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const ratingRef = useRef<HTMLDivElement>(null);
  const step = steps[pos]!;
  const index = step.at;
  // A set already marked as seen, such as one added on the caught page, is not asked about again.
  const five = step.five || queue?.[index]?.caught === true;
  // The step on screen, or null once the page is gone, so a rating that is saved late moves nobody.
  const onScreen = useRef<Step | null>(null);
  useEffect(() => {
    onScreen.current = step;
    return () => {
      onScreen.current = null;
    };
  }, [step]);

  const { data, error, isLoading, isError, refetch } = useQuery<WrapResponse>({
    queryKey: ['wrap', festivalId],
    queryFn: () => fetchWrap(festivalId),
  });

  // Freeze the list on first load so a rated set does not vanish from under the user mid-flow.
  useEffect(() => {
    if (data && queue === null) setQueue(selectSetsToRate([...data.planned, ...(data.caughtExtra ?? [])], data.festival));
  }, [data, queue]);

  useEffect(() => {
    if (queue) Object.assign(kept, { key, session: { queue, steps, seen, rated: ratedIds } });
  }, [key, queue, steps, seen, ratedIds]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      void qc.invalidateQueries({ queryKey: ['wrap', festivalId] });
      void qc.invalidateQueries({ queryKey: ['ratings', festivalId] });
      void qc.invalidateQueries({ queryKey: ['crew-wrap'] });
    },
    [qc, festivalId],
  );

  // Back and Forward in the browser go through the steps.
  const last = steps.length - 1;
  useEffect(() => {
    const onPop = () => {
      if (timer.current) clearTimeout(timer.current);
      setPos(Math.min(stepInHistory(), last));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [last]);

  // A reload loses the steps but not their history entries: go back to the first one, so Back leaves the page at once.
  const lost = useRef(start.lost);
  useEffect(() => {
    if (lost.current > 0) window.history.go(-lost.current);
    lost.current = 0;
  }, []);

  // Clearing the pending auto-advance keeps a quick Skip or Missed it from advancing twice.
  const goTo = useCallback(
    (following: Step) => {
      if (timer.current) clearTimeout(timer.current);
      setSteps((all) => [...all.slice(0, pos + 1), following]);
      setPos(pos + 1);
      void navigate({ to: '/rate', search: true, state: (s) => ({ ...s, rateStep: pos + 1 }), resetScroll: false });
    },
    [navigate, pos],
  );
  const advance = useCallback(() => goTo({ at: index + 1, five: false }), [goTo, index]);
  const next = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(advance, reduceMotion ? 0 : ADVANCE_DELAY_MS);
  }, [advance, reduceMotion]);

  // The button the user just pressed unmounts with its step, so the focus goes to the five steps of the same set, to the
  // new artist, or to the heading of the finished view when the queue has ended.
  const shownPos = useRef(pos);
  const shownAt = useRef(-Infinity);
  const isRepeatTap = useRepeatTap();
  useEffect(() => {
    if (shownPos.current === pos) return;
    shownPos.current = pos;
    shownAt.current = performance.now();
    setStatus('');
    const steps5 = step.five ? ratingRef.current?.querySelector('button') : null;
    (steps5 ?? artistRef.current ?? doneRef.current)?.focus();
  }, [pos, step]);

  const mark = useCallback(
    (setId: string, caught: boolean) => {
      if (!userId) return;
      markCaught(setId, caught, userId).catch((e) => toastError(e, "Couldn't save that. Try again."));
    },
    [userId, toastError],
  );

  const listLink = (
    <Link to="/caught" search={{ festival: festivalId }} className={buttonClasses({ variant: 'quiet', size: 'lg', className: 'no-underline' })}>
      {COPY_RATE.fullListSpoken}
    </Link>
  );
  const wrapLink = (
    <Link to="/wrap" search={{ festival: festivalId }} className={buttonClasses({ size: 'lg', className: 'no-underline' })}>
      {COPY.wrap.open}
    </Link>
  );

  if (archived) {
    return (
      <div className={PAGE}>
        <EmptyState headingLevel={1} title="This festival is archived" description="Ratings are closed." />
        <div className="flex flex-wrap justify-center gap-3">
          {wrapLink}
          {listLink}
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
        illustration="lineup"
        title={WRAP_STATE_COPY.notStarted.title}
        description={COPY_RATE.notStarted}
        cta={{ label: CAUGHT_PAGE_COPY.browse, onClick: () => void navigate({ to: '/' }) }}
      />
    );
  }

  const over = isWrapUnlocked(data.festival);
  if (queue.length === 0) {
    return (
      <div className={PAGE}>
        <BackLink to="/picks">Back to picks</BackLink>
        <h1 className="type-heading text-text-primary">{COPY_RATE.title}</h1>
        {/* Say which festival this is about, so an empty page is not mistaken for a missing one. */}
        <p className="text-sm text-text-secondary">{data.festival.name}</p>
        <div className="flex flex-1 flex-col justify-center-safe">
          <EmptyState
            illustration="lineup"
            title={over ? `Nothing to rate at ${data.festival.name}` : `Nothing to rate at ${data.festival.name} yet`}
            description={over ? 'Add the sets you saw.' : 'Sets you picked show up here after they end.'}
          />
          <div className="flex justify-center">{listLink}</div>
        </div>
      </div>
    );
  }

  if (index >= queue.length) {
    // The ratings cache also knows a rating that was cleared, and one that stayed when the next choice was refused.
    const saved = qc.getQueryData<{ setId: string }[]>(['ratings', festivalId]);
    const rated = queue.filter((q) => (saved ? saved.some((r) => r.setId === q.setId) : ratedIds[q.setId]));
    return (
      <div className={cn(PAGE, 'items-center justify-center-safe gap-3 text-center')}>
        <Picture name="done" />
        <h1 ref={doneRef} tabIndex={-1} data-focus-sink className="type-heading mt-2 text-balance text-text-primary">
          {rated.length === queue.length ? COPY_RATE.allRated : COPY_RATE.done}
        </h1>
        <p className="max-w-[32ch] text-pretty text-base text-text-secondary">
          {rated.length > 0 ? ratedLine(rated, data.festival.days) : COPY_RATE.noneRated}
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          {over ? (
            <>
              {wrapLink}
              {listLink}
            </>
          ) : (
            <Link to="/caught" search={{ festival: festivalId }} className={buttonClasses({ size: 'lg', className: 'no-underline' })}>
              {COPY_RATE.seeCaught}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const set = queue[index]!;
  const when = rateWhen(set, data.festival.days);
  const answer = (saw: boolean) => {
    mark(set.setId, saw);
    setSeen((prev) => ({ ...prev, [set.setId]: saw }));
    if (saw) goTo({ at: index, five: true });
    else advance();
  };
  const half = 'min-w-[min(100%,7.75rem)] flex-[1_1_calc(50%-4px)]';

  return (
    <div className={PAGE}>
      <BackLink to="/picks">Back to picks</BackLink>
      <h1 className="type-heading text-text-primary">{COPY_RATE.title}</h1>
      {!isCurrent && <p className="text-sm text-text-secondary">{data.festival.name}</p>}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-1">
        <p className="mr-auto whitespace-nowrap text-sm tabular-nums text-text-secondary">
          {index + 1} of {queue.length}
        </p>
        <Link
          to="/caught"
          search={{ festival: festivalId }}
          aria-label={COPY_RATE.fullListSpoken}
          className={buttonClasses({ variant: 'quiet', className: 'no-underline' })}
        >
          {COPY_RATE.fullList}
        </Link>
        <Button type="button" variant="quiet" onClick={advance}>
          {COPY_RATE.skip}
        </Button>
      </div>
      <ProgressLine value={index + 1} max={queue.length} label="Rating progress" />
      <p className="sr-only" role="status">
        {status}
      </p>

      {/* The space is small on a phone, so the question and the answers both fit on one of 320 by 568. */}
      <div className="mt-5 text-center sm:mt-8">
        <h2 ref={artistRef} tabIndex={-1} data-focus-sink className="type-display-sm text-balance text-text-primary wrap-anywhere">
          <ArtistNameButton name={set.artist || 'Unknown artist'} className="text-center" />
        </h2>
        {(set.stageName || when) && (
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2.5 text-sm text-text-secondary">
            {set.stageName && <StageName color={set.stageId ? getStageColor(set.stageId) : null} name={set.stageName} className="text-left" />}
            {when && <span>{when}</span>}
          </div>
        )}
        <p className="type-display-lg mt-5 text-balance sm:mt-8 text-text-primary">{five ? COPY_RATE.askRating : COPY_RATE.askSeen}</p>
      </div>

      <div
        className="contents"
        onClickCapture={(e) => {
          // A click by key or by a screen reader has detail 0 and always counts.
          if (e.detail > 0 && performance.now() - shownAt.current < STEP_READ_MS) return e.stopPropagation();
          // The second half of a double tap would take the rating away again.
          if (isRepeatTap(e)) return e.stopPropagation();
          // A click that clears the rating must cancel the pending advance before it fires.
          if (timer.current) clearTimeout(timer.current);
        }}
        // The browser clicks again for each repeat of a held Enter, and the focus is on the new step by then.
        onKeyDownCapture={(e) => e.repeat && e.key === 'Enter' && e.preventDefault()}
      >
        {five ? (
          <div ref={ratingRef} className="mt-4">
            <RatingButtons
              key={set.setId}
              setId={set.setId}
              festivalId={festivalId}
              showMemory={false}
              showCaption={false}
              onRated={() => {
                setRatedIds((prev) => ({ ...prev, [set.setId]: true }));
                // The answer can come after the person left the page or this step. Then only the count needs it.
                if (kept.key === key && kept.session) kept.session.rated = { ...kept.session.rated, [set.setId]: true };
                if (onScreen.current !== step) return;
                setStatus('Saved, next set');
                mark(set.setId, true);
                next();
              }}
            />
          </div>
        ) : (
          <>
            <div className="min-h-2 flex-1 lg:min-h-8 lg:flex-none" />
            {/* On a phone the two answers stand 8px above the tab bar, and the negative margins cancel the padding of the page.
                They are part of the page and not docked, so a long name or large text never puts them over the question.
                `relative` makes stickyBarRef give their height, so a toast stays above them. */}
            <div
              ref={stickyBarRef}
              role="group"
              aria-label={COPY_RATE.askSeen}
              className={cn(
                'relative -mx-2 -mb-6 flex flex-wrap gap-2 rounded-xl border border-border-edge bg-bg-card p-3 shadow-[0_4px_16px_var(--color-shade-8)] sm:-mx-4',
                'lg:static lg:m-0 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none',
                STICKY_BAR_CONTROLS,
              )}
            >
              <Button type="button" size="lg" variant="quiet" on={seen[set.setId] === false} onClick={() => answer(false)} className={half}>
                {COPY_RATE.missed}
              </Button>
              <Button type="button" size="lg" variant="quiet" on={seen[set.setId] === true} onClick={() => answer(true)} className={half}>
                {COPY_RATE.saw}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
