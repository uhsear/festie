import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useFestivalStore, useAuthStore, useCrewStore } from '@festie/shared/stores';
import { useFestivalCrew, useCrewCompare, useCrewPickAdd, useFestival, useFestivalReadOnly } from '@festie/shared/hooks';
import {
  compareAloneCopy,
  formatDayChip,
  memberSummary,
  noFestivalCrewCopy,
} from '@festie/shared/utils';
import type { Priority } from '@festie/shared/types';
import GuestTeaser from '../components/features/GuestTeaser';
import CrewSuggestionStrip from '../components/features/CrewSuggestionStrip';
import StaleNote from '../components/crew/StaleNote';
import EmptyState from '../components/ui/EmptyState';
import CompareColumn from '../components/compare/CompareColumn';
import CompareRow from '../components/compare/CompareRow';
import CompareSummary from '../components/compare/CompareSummary';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { Users } from 'lucide-react';
import { useStageColor } from '../hooks/useStageColor';
import { cn } from '../lib/utils';
import { useToast } from '../lib/toastContext';

export default function CompareView() {
  return (
    <RenderErrorBoundary name="compare">
      <CompareViewInner />
    </RenderErrorBoundary>
  );
}

// Room kept under the grid for the main area's bottom padding, and the shortest grid worth scrolling.
const GRID_BOTTOM_GAP = 16;
const GRID_MIN_HEIGHT = 240;

const SORT_BUTTON =
  'min-h-11 px-3 rounded-full border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

// A row of the grid is about this tall, so the placeholder fills the screen the way the grid will.
const SKELETON_ROW_HEIGHT = 'h-[8.5rem] lg:h-14';

/** The page's frame while the crew or its picks load: the real page replaces it without moving anything below. */
function CompareSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="compare-page pb-24">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="max-w-6xl mx-auto">
        <div className="pb-2">
          <div className="skeleton-shimmer h-7 w-48 rounded" />
          <div className="skeleton-shimmer mt-2 h-4 w-64 max-w-full rounded" />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="skeleton-shimmer h-11 w-20 rounded-full" />
          <div className="skeleton-shimmer h-11 w-32 rounded-full" />
        </div>
        <div className="mt-2">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
            <div key={row} className={cn('skeleton-shimmer mb-px rounded', SKELETON_ROW_HEIGHT, row > 3 && 'hidden lg:block')} />
          ))}
        </div>
      </div>
    </div>
  );
}

function CompareViewInner() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const readOnly = useFestivalReadOnly();
  const [sort, setSort] = useState<'time' | 'mix'>('time');

  const { status, crew, festivalName, hasCrews, retry: retryCrew } = useFestivalCrew();
  const crewError = useCrewStore((s) => s.error);
  const ready = status === 'ready';
  const { columns, rows, freeTogether, together, notThere, timeZone, alone, loading, error, refresh } = useCrewCompare(
    sort,
    ready,
  );
  // One array for every row, so memo(CompareRow) can skip the rows when the screen redraws.
  const rowColumns = useMemo(() => columns.map((c) => ({ id: c.profileId, isMe: c.isMe })), [columns]);
  const days = useFestivalStore((s) => s.days);
  const festivals = useFestivalStore((s) => s.festivals);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const refreshFailed = useFestivalStore((s) => s.refreshFailed);
  // The grid fills the space left in the main area below the summary and sort row, so page and grid do not both scroll.
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [gridMaxHeight, setGridMaxHeight] = useState<number>();
  useEffect(() => {
    const main = grid?.closest('main');
    if (!grid || !main) return;
    const measure = () => {
      const top = grid.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      setGridMaxHeight(Math.max(GRID_MIN_HEIGHT, main.clientHeight - top - GRID_BOTTOM_GAP));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    const page = grid.closest('.compare-page');
    if (page) observer.observe(page);
    return () => observer.disconnect();
  }, [grid]);
  const { toast, toastUndo, toastError } = useToast();
  const { getStageColor: getStageColorRaw, getStageName } = useFestival();
  const getStageColor = useStageColor(getStageColorRaw);

  const addPick = useCrewPickAdd(
    { undo: (message, onUndo) => toastUndo(message, onUndo), error: toastError },
    "Couldn't save your pick. Try again.",
  );
  // The cell moves focus to the new pick after Add; Undo swaps that pick back for Add, so focus follows it.
  const focusAfterUndo = useRef<Element | null>(null);
  useEffect(() => {
    const row = focusAfterUndo.current;
    if (!row) return;
    const add = row.querySelector<HTMLElement>('td button');
    // A row that left the grid (another day) must not take focus when its set shows again.
    if (add || !row.isConnected) focusAfterUndo.current = null;
    add?.focus();
  }, [rows]);
  const handleAdd = useCallback(
    async (setId: string, priority: Priority) => {
      const index = rows.findIndex((r) => r.set.id === setId);
      const row = rows[index];
      if (!row) return;
      const rowElement = grid?.querySelectorAll('tbody tr')[index] ?? null;
      const added = await addPick(row.set, priority, {
        onUndo: () => {
          focusAfterUndo.current = rowElement;
        },
        onFailed: () => {
          focusAfterUndo.current = null;
        },
      });
      // Rejects after the toast so the cell can drop its focus handoff.
      if (!added) throw new Error('The pick was not saved.');
    },
    [rows, grid, addPick],
  );

  // A failed refresh keeps a grid that already loaded; only an empty grid gets the full-screen error.
  useEffect(() => {
    if (error && rows.length > 0) toast(error, 'error');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toast once per error; rows.length is read at error time only
  }, [error]);

  if (!user) return <GuestTeaser mode="crew" />;

  if (status === 'loading') return <CompareSkeleton label="Loading your crew…" />;

  if (status === 'error') {
    return (
      <div className="max-w-2xl mx-auto">
        <EmptyState
          illustration="loadError"
          headingLevel={1}
          title="Couldn't load your crew"
          description={crewError ?? 'Check your connection, then try again.'}
          cta={{ label: 'Try again', onClick: retryCrew }}
        />
      </div>
    );
  }

  if (status === 'joining') {
    return (
      <div className="max-w-2xl mx-auto">
        <EmptyState
          illustration="offline"
          headingLevel={1}
          title="Joining when you're back online"
          description="Your join is saved on this device. The crew opens once you reconnect."
        />
      </div>
    );
  }

  if (status === 'none' || !crew) {
    const forFestival = hasCrews ? noFestivalCrewCopy(festivalName) : null;
    return (
      <div className="max-w-2xl mx-auto">
        <EmptyState
          illustration="crew"
          headingLevel={1}
          title={forFestival?.title ?? 'No crew yet'}
          description={forFestival?.description ?? 'Make a crew or join one with a code to plan together.'}
          cta={{ label: 'Create or join a crew', onClick: () => navigate({ to: '/crew' }).catch(() => {}) }}
        />
      </div>
    );
  }

  if (loading) return <CompareSkeleton label="Loading crew picks…" />;

  // With everyone else Not going, keep the screen so the day selector can reach another day.
  if (alone) {
    const copy = compareAloneCopy(currentFestival, days, festivals, festivalName);
    const { cta } = copy;
    return (
      <div className="max-w-2xl mx-auto">
        <EmptyState
          icon={<Users className="w-12 h-12" aria-hidden="true" />}
          headingLevel={1}
          title={copy.title}
          description={copy.description}
          cta={
            cta?.kind === 'open-festival'
              ? { label: cta.label, onClick: () => void selectFestival(cta.festivalId).catch(() => {}) }
              : cta
                ? { label: cta.label, onClick: () => navigate({ to: '/crew' }).catch(() => {}) }
                : undefined
          }
          secondaryCta={{ label: 'Refresh', onClick: () => void refresh() }}
        />
      </div>
    );
  }

  if (error && rows.length === 0) {
    return (
      <div className="max-w-2xl mx-auto">
        <EmptyState
          illustration="loadError"
          headingLevel={1}
          title="Couldn't load crew picks"
          description={error}
          cta={{ label: 'Try again', onClick: () => void refresh() }}
        />
      </div>
    );
  }

  const b2bSeparator = currentFestival?.b2bSeparator;

  return (
    <div className="compare-page pb-24">
      <header className="pb-2 max-w-6xl mx-auto">
        <h1 className="text-xl font-display font-bold text-text-primary">Compare schedules</h1>
        <p className="text-sm text-text-secondary mt-1">
          {crew.name} {'·'} {festivalName}
        </p>
        <StaleNote show={refreshFailed} onRetry={refresh} />
      </header>

      <div className="max-w-6xl mx-auto mt-2">
        {/* auto-fit gives the summary the full width when the strip has nothing to show. */}
        <div className="lg:grid lg:grid-cols-[repeat(auto-fit,minmax(20rem,1fr))] lg:gap-3 lg:items-start">
          <CrewSuggestionStrip title="Your crew is seeing, you're missing" />
          <CompareSummary
            columns={columns}
            freeTogether={freeTogether}
            together={together}
            timeZone={timeZone}
          />
        </div>
        {notThere.length > 0 && days[selectedDay] && (
          <p className="mb-2 text-sm text-text-secondary">
            Not there {formatDayChip(days[selectedDay]).label}: {memberSummary(notThere.map((c) => c.name))}
          </p>
        )}
        <div role="group" aria-label="Sort by" className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-sm text-text-secondary" aria-hidden="true">
            Sort by
          </span>
          {(
            [
              ['time', 'Time'],
              ['mix', 'Most picked'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={sort === key}
              onClick={() => setSort(key)}
              className={cn(
                SORT_BUTTON,
                sort === key
                  ? 'border-accent-aqua bg-accent-aqua/15 text-text-primary'
                  : 'border-border-light text-text-secondary',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div id="compare-panel">
        {rows.length === 0 ? (
          <div className="max-w-2xl mx-auto mt-6">
            <EmptyState
              icon={<Users className="w-12 h-12" aria-hidden="true" />}
              title="No picks on this day yet"
              description="Switch days or have your crew add picks to see the overlap."
              cta={{ label: 'Refresh', onClick: () => void refresh() }}
            />
          </div>
        ) : (
          <>
            {columns.length > 2 && (
              <p className="max-w-6xl mx-auto mt-2 text-sm text-text-secondary sm:hidden">
                Swipe the grid sideways for more members.
              </p>
            )}
            {/* Below lg the grid is its own scroller on both axes (overflow-x-auto alone made a non-scrolling box for sticky cells). From lg up it is not a scroller, so the header pins to the page's main scroller. */}
            <div
              ref={setGrid}
              style={{ '--grid-max-h': gridMaxHeight ? `${gridMaxHeight}px` : undefined } as React.CSSProperties}
              className="max-w-6xl mx-auto mt-2 overflow-auto max-h-[var(--grid-max-h,calc(100dvh-8rem))] [overscroll-behavior-y:auto] lg:overflow-visible lg:max-h-none"
              role="region"
              aria-label="Crew picks by set"
              tabIndex={0} // eslint-disable-line jsx-a11y/no-noninteractive-tabindex -- intentional: keeps this overflow-x-auto table keyboard-scrollable; rule only exempts role=tabpanel
            >
              <table className="w-full border-separate border-spacing-0">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-muted">
                    <th scope="col" className="sticky left-0 top-0 bg-bg-primary z-30 py-2 pl-2.5 pr-3 min-w-[132px] sm:min-w-[180px]">
                      Set
                    </th>
                    {columns.map((c) => (
                      <CompareColumn key={c.profileId} id={c.profileId} name={c.name} isMe={c.isMe} color={c.color} roomy={columns.length <= 4} />
                    ))}
                  </tr>
                </thead>
                {/* The pinned header is opaque: a control tabbed to from below must stop under it, not behind it. */}
                <tbody className="[&_:is(a,button)]:scroll-mt-25">
                  {rows.map(({ set, picks, mine, topPriority, pickers }) => (
                    <CompareRow
                      key={set.id}
                      set={set}
                      mine={mine}
                      picks={picks}
                      topPriority={topPriority}
                      columns={rowColumns}
                      stageColor={getStageColor(set.stageId)}
                      stageName={getStageName(set.stageId) ?? ''}
                      isConsensus={pickers === columns.length && columns.length > 1}
                      b2bSeparator={b2bSeparator}
                      onAdd={readOnly ? undefined : handleAdd}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
