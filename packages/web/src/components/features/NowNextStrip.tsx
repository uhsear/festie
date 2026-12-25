import { useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useFestivalStore, useAuthStore } from '@festie/shared/stores';
import { useFestival } from '@festie/shared/hooks';
import {
  selectNowNext,
  resolveFestivalTimeZone,
  isAnotherDayThanToday,
  artistDisplayName,
  fmtStartsIn,
  fmtTimeLeft,
} from '@festie/shared/utils';
import { useNow } from '../../hooks/useSetStatus';
import { cn } from '../../lib/utils';
import ArtistName, { RowOpenButton } from './ArtistName';

/**
 * Today's pick playing now or next, whatever day is being looked at. The festival-day banner reads it to step aside:
 * reading the selected day there would add and remove the banner, and move the day tabs, on every day tap.
 */
export function useNowNextToday() {
  const user = useAuthStore((s) => s.user);
  const sets = useFestivalStore((s) => s.sets);
  const days = useFestivalStore((s) => s.days);
  const picks = useFestivalStore((s) => s.currentProfile?.picks);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const nowMs = useNow();
  const timeZone = resolveFestivalTimeZone(currentFestival);

  const selection = useMemo(() => {
    if (!user || !picks || Object.keys(picks).length === 0) return null;
    return selectNowNext({ sets, days, picks, nowMs, timeZone, upcomingLimit: 1 });
  }, [user, picks, sets, days, nowMs, timeZone]);

  const current = selection?.current[0];
  const focus = current ?? selection?.upcoming[0];
  if (!focus) return null;
  return { selection: selection!, current, focus, nowMs, timeZone, currentFestival };
}

/** What the strip announces, or null when it renders nothing: it steps aside while another day is selected. */
export function useNowNextFocus() {
  const found = useNowNextToday();
  const days = useFestivalStore((s) => s.days);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  if (!found || isAnotherDayThanToday(selectedDay, days, found.nowMs, found.timeZone)) return null;
  return { ...found, selectedDay };
}

/**
 * Compact "Now / Up next" strip for the lineup cards.
 * Reads the picked set playing now (a "+N more live" count covers concurrent
 * picks), else the soonest upcoming pick, and opens Now & Next. Renders nothing for guests, users without picks, or when nothing
 * is playing or upcoming. Uses the same selector as festival-mode.
 */
export default function NowNextStrip() {
  const navigate = useNavigate();
  const { getStageName } = useFestival();
  const found = useNowNextFocus();
  if (!found) return null;
  const { selection, current, focus, selectedDay, nowMs, timeZone, currentFestival } = found;

  const isNow = !!current;
  // The strip is about the clock, not the list: on another day's tab it says so rather than seem to describe that list.
  const nowOnAnotherDay = isNow && typeof selectedDay === 'number' && selectedDay !== focus.set.dayIndex;
  // Concurrent live picks: the lead is the set ending first (same order as the Now & Next list); the rest fold into a count.
  const moreLive = isNow ? selection.current.length - 1 : 0;
  const moreLabel = moreLive > 0 ? `+${moreLive} more live` : '';
  const name = artistDisplayName(focus.set, currentFestival?.b2bSeparator);
  const stage = getStageName(focus.set.stageId) ?? focus.set.stageName ?? '';
  const timing = isNow ? fmtTimeLeft(focus.end, nowMs) : fmtStartsIn(focus.start, nowMs, timeZone);
  const progress = isNow
    ? Math.min(100, Math.max(0, ((nowMs - focus.start) / Math.max(1, focus.end - focus.start)) * 100))
    : 0;

  return (
    <section aria-label="Now and next" className="flex-[1_1_340px] min-w-0">
      <div
        key={focus.set.id}
        data-testid="now-next-strip"
        className={cn(
          'fm-card-enter motion-reduce:animate-none relative flex w-full min-h-14 items-center gap-3 overflow-hidden rounded-xl border border-border-default bg-bg-card px-4 text-left',
          // Below 22rem (a small phone, or large text) the name takes a full second line, or the label and the time squeeze it out.
          'max-[22rem]:flex-wrap max-[22rem]:gap-y-1 max-[22rem]:pt-2',
          isNow ? 'pb-4 border-l-[3px] border-l-live-fill' : 'max-[22rem]:pb-2',
        )}
      >
        <RowOpenButton
          label={`${isNow ? 'Now playing' : 'Up next'}: ${name}${stage ? ` at ${stage}` : ''}, ${timing}.${moreLabel ? ` ${moreLabel}.` : ''} Open Now and Next.`}
          onClick={() => navigate({ to: '/festival-mode' })}
        />
        <span
          className={
            isNow
              ? 'inline-flex sm:shrink-0 sm:whitespace-nowrap items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-live-text'
              : 'sm:shrink-0 sm:whitespace-nowrap text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary'
          }
        >
          {isNow && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-live-fill" />}
          {isNow ? (nowOnAnotherDay ? 'NOW · TODAY' : 'NOW') : 'UP NEXT'}
        </span>
        <span className="min-w-0 max-w-[720px] max-[22rem]:order-last max-[22rem]:basis-full">
          <span className="block text-lg font-bold text-text-primary line-clamp-2 break-words">
            <ArtistName set={focus.set} separator={currentFestival?.b2bSeparator} />
          </span>
          {(stage || moreLabel) && (
            <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-text-secondary">
              <span className="min-w-0 line-clamp-2 break-words">{stage}</span>
              {moreLabel && (
                <span data-testid="now-next-more" className="shrink-0 text-xs font-semibold text-live-text">
                  {moreLabel}
                </span>
              )}
            </span>
          )}
        </span>
        <span className="shrink-0 text-sm font-semibold text-text-secondary tabular-nums">{timing}</span>
        <ChevronRight className="ml-auto h-5 w-5 shrink-0 text-text-secondary max-[22rem]:hidden" aria-hidden="true" />
        {isNow && (
          // Inset by the card radius so the bar follows the rounded corners instead of being clipped to a hairline.
          <span aria-hidden="true" className="absolute inset-x-3 bottom-1.5 h-1 rounded-full bg-live-ring">
            <span
              data-testid="now-next-progress"
              className="block h-full rounded-full bg-live-fill forced-colors:bg-[Highlight]"
              style={{ width: `${progress}%` }}
            />
          </span>
        )}
      </div>
    </section>
  );
}
