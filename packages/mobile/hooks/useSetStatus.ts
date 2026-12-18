import { useMemo, useSyncExternalStore } from 'react';
import type { Festival, FestivalDay, FestivalSet } from '@festie/shared/types';
import { festivalPhase, getSetStatus, resolveFestivalTimeZone, type SetStatusResult } from '@festie/shared/utils';
import { useFestivalDataStore } from '@festie/shared/stores';
import { getNow, subscribeInterval } from './useNow';

const TICK_MS = 60_000;
const subscribeTick = (listener: () => void) => subscribeInterval(TICK_MS, listener);

// Every card on screen asks "is the festival live?" for the same festival once a minute, so keep the last answer.
let phaseMemo: { festival: Festival | null; days: FestivalDay[]; minute: number; live: boolean } | null = null;
function festivalIsLive(festival: Festival | null, days: FestivalDay[], nowMs: number): boolean {
  const minute = Math.floor(nowMs / TICK_MS);
  if (phaseMemo && phaseMemo.festival === festival && phaseMemo.days === days && phaseMemo.minute === minute) {
    return phaseMemo.live;
  }
  const live = festivalPhase(festival, days, new Date(nowMs)) === 'live';
  phaseMemo = { festival, days, minute, live };
  return live;
}

/** What a card reads of a set's status; `progress` is whole percents, which is all the bar and the label show. */
export type CardSetStatus = Pick<SetStatusResult, 'status' | 'label' | 'progress'> & { festivalLive: boolean };

/**
 * Everything a card shows about a set's status, as one string. The card re-renders only when this
 * string changes, so a "later" or "past" card sleeps through the minute ticks and a live card wakes
 * for each whole percent of progress. The key holds exactly what the card reads: status, label, the
 * rounded progress, and (for an ended set) whether the festival is live, which decides dimming.
 */
export function statusKey(
  set: FestivalSet,
  nowMs: number,
  days: FestivalDay[],
  timeZone: string | undefined,
  festival: Festival | null,
): string {
  const s = getSetStatus(set, new Date(nowMs), days, timeZone);
  const live = s.status === 'past' && festivalIsLive(festival, days, nowMs);
  return JSON.stringify([s.status, s.label, Math.round(s.progress * 100), live]);
}

function parseStatusKey(key: string): CardSetStatus {
  const [status, label, percent, festivalLive] = JSON.parse(key) as [SetStatusResult['status'], string, number, boolean];
  return { status, label, progress: percent / 100, festivalLive };
}

/**
 * Computes a set's live status (LIVE / soon / upcoming / later / past / TBA) relative to the current
 * time. It follows the shared 60-second clock (`useNow`'s bucket, which snaps to the real clock on app
 * foreground) but re-renders only when the status a card would show changes. Mirrors the web useSetStatus
 * hook but reads days from mobile's festivalDataStore. The status logic itself is the shared getSetStatus util.
 */
export function useSetStatus(set: FestivalSet): CardSetStatus {
  const days = useFestivalDataStore((s) => s.days);
  const festival = useFestivalDataStore((s) => s.currentFestival);
  // Validate through the shared resolver so a garbage IANA id can never reach
  // Intl and crash the render (undefined → device-local frame).
  const timeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));

  const getKey = () => statusKey(set, getNow(), days, timeZone, festival);
  const key = useSyncExternalStore(subscribeTick, getKey, getKey);
  return useMemo(() => parseStatusKey(key), [key]);
}
