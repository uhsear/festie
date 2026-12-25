/**
 * nextLead.ts: "what is next for me" today, one answer for the lineup, Now & Next and the map. Pure: the clock comes in.
 * Import it by its own path (`@festie/shared/utils/nextLead`); it is not in the barrel, so the start of the web app
 * never loads it.
 */
import { DAY_COPY } from '../constants/dayCopy';
import { fmtStartsIn, fmtTimeLeft, type DayOfSet, type NowNextSelection } from './nowNext';
import { PRIORITY_RANK } from './priorityOrder';

const SOON_MIN = 30;

export interface NextLead {
  kind: 'next' | 'playing';
  label: string;
  set: DayOfSet;
  /** `in 40 min` or `Sat 8:00 PM`; `15 min left` for a pick that plays. */
  big: string;
  /** The next pick starts in 30 minutes or less. */
  soon: boolean;
}

const rank = (s: DayOfSet): number => (s.priority ? PRIORITY_RANK[s.priority] : Infinity);

/**
 * The next pick of the festival day that contains `nowMs`; else the pick that plays and ends first; else null. Must goes
 * before Want and Want before Maybe at the same start.
 *
 * The first value is `selectNowNext` with the person's picks and more than one upcoming set, or a tie cannot be seen. It
 * does not know which day is open: on another day's tab (`isAnotherDayThanToday`) show no lead.
 */
export function nextLead(
  { dayIndex, current, upcoming }: Pick<NowNextSelection, 'dayIndex' | 'current' | 'upcoming'>,
  nowMs: number,
  timeZone?: string,
): NextLead | null {
  const today = dayIndex === null ? [] : upcoming.filter((s) => s.priority && s.set.dayIndex === dayIndex);
  const [next] = [...today].sort((a, b) => a.start - b.start || rank(a) - rank(b));
  if (next) {
    return {
      kind: 'next',
      label: DAY_COPY.lead.next,
      set: next,
      big: fmtStartsIn(next.start, nowMs, timeZone),
      // Whole minutes, so it changes together with the words of `big`.
      soon: Math.floor((next.start - nowMs) / 60_000) <= SOON_MIN,
    };
  }
  const playing = current.find((s) => s.priority);
  if (!playing) return null;
  return { kind: 'playing', label: DAY_COPY.lead.playing, set: playing, big: fmtTimeLeft(playing.end, nowMs), soon: false };
}
