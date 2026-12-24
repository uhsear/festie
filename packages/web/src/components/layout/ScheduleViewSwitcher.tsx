import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { LayoutGrid, Columns3 } from 'lucide-react';
import { useFestivalStore } from '@festie/shared';
import { COPY } from '@festie/shared/constants';
import { SCHEDULE_VIEWS, isScheduleView } from '@festie/shared/utils';
import { cn } from '../../lib/utils';
import { useAnswerFirst } from '../../hooks/useAnswerFirst';
import { useGlide } from '../../hooks/useGlide';

/**
 * In-page switcher for the schedule views (Cards / Grid),
 * mirroring the mobile SegmentedControl. SubHeader renders it in its first row; below sm and in short windows only the icons show. Folds what used to be three separate
 * bottom-nav/header tabs into one "Schedule" destination — the nav now carries
 * a single Schedule tab and this control swaps the view in place.
 *
 * Per-tab chunk prefetchers live in BottomNav; navigating here reuses the
 * already-warmed route chunks.
 */
// Web folds Timeline into the whole-day Grid (/timeline redirects to /grid), so
// it lists every shared schedule view except Timeline.
const VIEW_ICON = { cards: LayoutGrid, grid: Columns3 } as const;
const VIEWS = SCHEDULE_VIEWS.flatMap(({ key, label }) =>
  key === 'timeline' ? [] : [{ key: `/${key}` as const, label, Icon: VIEW_ICON[key] }],
);

/** Paths the schedule switcher applies to. `/` is the cards view alias. */
const SCHEDULE_PATHS = ['/', '/cards', '/timeline', '/grid'] as const;

export function isSchedulePath(pathname: string): boolean {
  return (SCHEDULE_PATHS as readonly string[]).includes(pathname);
}

export default function ScheduleViewSwitcher({ className }: { className?: string }) {
  const location = useLocation();

  const scheduleView = useFestivalStore((s) => s.scheduleView);
  const setScheduleView = useFestivalStore((s) => s.setScheduleView);

  const sets = useFestivalStore((s) => s.sets) ?? [];
  const activeKey = location.pathname === '/' ? '/cards' : location.pathname;
  const navigate = useNavigate();
  const { shown, answerLink } = useAnswerFirst(activeKey);
  const trackRef = useRef<HTMLDivElement>(null);
  useGlide(trackRef, shown);
  // The grid lays sets out by time, so while no set has a time (or there is no set yet) only Cards shows every act.
  // The Grid segment stays, disabled, like mobile; a deep link to /grid keeps it active.
  const timesNotOut = !sets.some((set) => set.startTime && set.endTime);

  // Remember the view the person chose. `/` is an alias nobody chose, so it is not recorded.
  useEffect(() => {
    const view = location.pathname.slice(1);
    if (isScheduleView(view) && view !== scheduleView) setScheduleView(view);
  }, [location.pathname, scheduleView, setScheduleView]);

  return (
    <nav className={cn('ml-auto shrink-0', className)} aria-label={COPY.grid.scheduleView}>
      <div ref={trackRef} className="relative isolate flex gap-0.5 p-0.5 rounded-full bg-bg-secondary">
        <span className="glide-thumb bg-accent-aqua" aria-hidden="true" />
        {VIEWS.map(({ key, label, Icon }) => {
          const active = key === activeKey;
          if (timesNotOut && key === '/grid' && !active) {
            return (
              <button
                key={key}
                type="button"
                disabled
                title={COPY.grid.tbaTitle}
                className="inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 max-sm:px-3 max-sm:min-w-11 min-h-11 text-[length:var(--font-size-14)] font-semibold bg-transparent text-text-muted opacity-60 cursor-not-allowed [&_svg]:w-4 [&_svg]:h-4"
              >
                <Icon aria-hidden="true" />
                <span className="max-sm:sr-only short:sr-only">{label}</span>
                <span className="sr-only">{COPY.grid.tbaTitle}</span>
              </button>
            );
          }
          return (
            <Link
              key={key}
              to={key}
              onClick={(e) => answerLink(e, key, () => navigate({ to: key }))}
              aria-current={active ? 'page' : undefined}
              data-glide-on={key === shown ? '' : undefined}
              title={label}
              className={cn(
                'inline-flex no-underline items-center justify-center gap-1.5 rounded-full px-3.5 max-sm:px-3 max-sm:min-w-11 min-h-11 text-[length:var(--font-size-14)] font-semibold',
                'cursor-pointer transition-[scale] duration-(--duration-med) motion-reduce:!transition-none ease-(--ease-out) press-scale',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
                '[&_svg]:w-4 [&_svg]:h-4',
                key === shown
                  ? 'bg-accent-aqua text-[var(--text-on-light-accent)]'
                  : 'bg-transparent text-text-secondary hover:text-text-primary',
              )}
            >
              <Icon aria-hidden="true" />
              <span className="max-sm:sr-only short:sr-only">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
