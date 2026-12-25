import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { LayoutGrid, Columns3 } from 'lucide-react';
import { useFestivalStore } from '@festie/shared';
import { COPY } from '@festie/shared/constants';
import { SCHEDULE_VIEWS, dayHasTimedSets, isScheduleView } from '@festie/shared/utils';
import { cn } from '../../lib/utils';
import { useAnswerFirst } from '../../hooks/useAnswerFirst';
import { useGlide } from '../../hooks/useGlide';
import { CHOSEN, SEGMENT, SEGMENT_REST, SEGMENT_THUMB, SEGMENT_TRACK } from '../ui/choiceLook';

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

const PART = 'px-3.5 max-sm:px-3 max-sm:min-w-11 [&_svg]:size-4';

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
  const timesNotOut = !dayHasTimedSets(sets);

  // Remember the view the person chose. `/` is an alias nobody chose, so it is not recorded.
  useEffect(() => {
    const view = location.pathname.slice(1);
    if (isScheduleView(view) && view !== scheduleView) setScheduleView(view);
  }, [location.pathname, scheduleView, setScheduleView]);

  return (
    <nav className={cn('ml-auto shrink-0', className)} aria-label={COPY.grid.scheduleView}>
      <div ref={trackRef} className={cn(SEGMENT_TRACK, 'flex')}>
        <span className={SEGMENT_THUMB} aria-hidden="true" />
        {VIEWS.map(({ key, label, Icon }) => {
          const active = key === activeKey;
          if (timesNotOut && key === '/grid' && !active) {
            return (
              <button
                key={key}
                type="button"
                disabled
                title={COPY.grid.tbaTitle}
                // Not the SEGMENT classes: a part that cannot open must not answer a press.
                className={cn(PART, 'inline-flex items-center justify-center gap-1.5 min-h-11 rounded-full text-sm font-semibold')}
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
              className={cn(PART, SEGMENT, key === shown ? CHOSEN : SEGMENT_REST)}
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
