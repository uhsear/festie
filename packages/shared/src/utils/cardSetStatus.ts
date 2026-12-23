import type { Festival, FestivalDay, FestivalSet } from '../types/domain';
import { festivalPhase } from './festivalTime';
import { getSetStatus, type SetStatusResult } from './setStatus';

// Every card on screen asks "is the festival live?" for the same festival once a minute, so keep the last answer.
let phaseMemo: { festival: Festival | null; days: FestivalDay[]; minute: number; live: boolean } | null = null;
function festivalIsLive(festival: Festival | null, days: FestivalDay[], nowMs: number): boolean {
  const minute = Math.floor(nowMs / 60_000);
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

/** Reads a {@link statusKey} back into the fields a card shows. */
export function parseStatusKey(key: string): CardSetStatus {
  const [status, label, percent, festivalLive] = JSON.parse(key) as [SetStatusResult['status'], string, number, boolean];
  return { status, label, progress: percent / 100, festivalLive };
}
