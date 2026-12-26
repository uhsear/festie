import { useMemo } from 'react';
import { useFestivalStore, useAuthStore } from '@festie/shared/stores';
import { selectNowNext, resolveFestivalTimeZone, isAnotherDayThanToday } from '@festie/shared/utils';
import { useNow } from './useSetStatus';

/**
 * Today's pick playing now or next, whatever day is being looked at. The festival-day banner reads it to step aside:
 * reading the selected day there would add and remove the banner, and move the day tabs, on every day tap.
 * It lives apart from NowNextStrip because the shell reads it on every page, and only the lineup draws the strip.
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
