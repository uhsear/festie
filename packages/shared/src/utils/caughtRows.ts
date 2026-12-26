/**
 * caughtRows.ts: the words of "What you caught" and "Rate your night", the same on web and phone. Pure. Import it by its
 * own path (`@festie/shared/utils/caughtRows`); it is not in the barrel, so the start of the web app never loads it.
 */
import { billedNameSegments, type ArtistSheetTarget } from './artistSheet';
import { dayOfStart } from './calendarDays';
import { CAUGHT_COPY, caughtDayLabel, checklistCountLine, type ChecklistRow } from './caught';
import { dayShortLabel } from './crewDays';
import { setRowWords, type RowWords } from './dayRows';
import { formatSetTimeRange } from './scheduleFormat';
import type { FestivalSet } from '../types/domain';
import type { WrapFestival, WrapPlannedSet, WrapResponse } from '../types/wrap';

export const CAUGHT_PAGE_COPY = {
  add: 'Add a set',
  addField: 'Add a set I caught',
  addHint: 'Artist or stage',
  /** Under a search that found nothing. */
  alreadyIn: 'Your picks are already in the list.',
  notPlayed: 'Not played yet',
  added: 'Added',
  empty: { title: 'Nothing to mark yet', text: 'After your first set ends, it shows up here.' },
  browse: 'Browse the lineup',
} as const;

export const RATE_PAGE_COPY = {
  title: 'Rate your night',
  saw: 'Saw it',
  missed: 'Missed it',
  askSeen: 'Did you see it?',
  askRating: 'How was it?',
  fullList: 'Full list',
  /** The spoken name of `fullList`, and the button on a page of its own. */
  fullListSpoken: 'See the full list',
  skip: 'Skip',
  allRated: 'All rated',
  done: "That's everything for now",
  noneRated: 'Rate any set from the full list whenever you like.',
  seeCaught: 'See what you caught',
  notStarted: 'After your first set ends, you can rate it here.',
} as const;

type FestivalDays = WrapFestival['days'];
type RowFacts = Pick<ChecklistRow, 'setId' | 'artist' | 'stageName' | 'dayIndex' | 'startTime' | 'endTime'>;

/** The words of one row: the name, then "2–3 PM, Main Stage". */
export function caughtRowWords(row: RowFacts, days: FestivalDays): RowWords {
  const set = {
    id: row.setId,
    artist: row.artist || CAUGHT_COPY.unknownArtist,
    dayIndex: row.dayIndex ?? undefined,
    startTime: row.startTime ?? '',
    endTime: row.endTime ?? '',
  } as FestivalSet;
  return setRowWords(set, { stageName: row.stageName, days });
}

/** The artist sheet of a row whose lineup is not loaded: one sheet that lists every artist of a B2B set. */
export const billedTarget = (artist: string, separator?: string): ArtistSheetTarget => ({
  title: artist,
  artists: billedNameSegments(artist, separator).flatMap((s) => s.target.artists),
});

/** "3 to mark" while something is left to mark, else what you saw and missed. */
export const caughtCountLine = (counts: Parameters<typeof checklistCountLine>[0]): string =>
  checklistCountLine(counts.toMark > 0 ? { saw: 0, skipped: 0, toMark: counts.toMark } : counts);

/** A day opens once a set of it has started. When none has, the first one is open. */
export function dayOpensFirst(days: ReadonlyArray<{ rows: ReadonlyArray<Pick<ChecklistRow, 'started'>> }>, index: number): boolean {
  const started = (i: number) => days[i]!.rows.some((r) => r.started);
  return started(index) || (index === 0 && !days.some((_, i) => started(i)));
}

/** "Thu": the day a set starts on, to stand beside its time. A set after midnight starts on the day after its list. */
export function startDayLabel(
  set: { dayIndex?: number | null; startTime?: string | null },
  days: ReadonlyArray<{ date: string; label?: string | null }>,
): string | undefined {
  if (set.dayIndex == null) return undefined;
  const day = days[set.dayIndex];
  return dayShortLabel(dayOfStart({ date: day?.date ?? '', label: day?.label ?? '' }, set.startTime), set.dayIndex);
}

/** "Thu 2–3 PM", with the parts that are known. */
export const rateWhen = (set: Pick<WrapPlannedSet, 'dayIndex' | 'startTime' | 'endTime'>, days: FestivalDays): string =>
  [startDayLabel(set, days), formatSetTimeRange({ startTime: set.startTime ?? '', endTime: set.endTime ?? '' })].filter(Boolean).join(' ');

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** "Four sets from Thursday are on your list." Without the day when the sets are from several days. */
export function ratedLine(rated: ReadonlyArray<Pick<WrapPlannedSet, 'dayIndex'>>, days: FestivalDays): string {
  const n = rated.length;
  const dayIndex = rated[0]?.dayIndex ?? null;
  const oneDay = dayIndex !== null && rated.every((s) => s.dayIndex === dayIndex);
  const from = oneDay ? ` from ${caughtDayLabel(days[dayIndex], dayIndex)}` : '';
  return `${NUMBER_WORDS[n] ?? n.toLocaleString('en-US')} ${n === 1 ? 'set' : 'sets'}${from} ${n === 1 ? 'is' : 'are'} on your list.`;
}

/** Copy of the wrap data with one rating applied, so a list that shows it needs no new load. */
export function applyRating(wrap: WrapResponse, setId: string, rating: number | null): WrapResponse {
  const put = <T extends { setId: string; rating: number | null }>(s: T): T => (s.setId === setId ? { ...s, rating } : s);
  return { ...wrap, planned: wrap.planned.map(put), caughtExtra: wrap.caughtExtra?.map(put) };
}

/** The label of the pill that a rating folds to. A tap opens the five steps again. */
export const ratingPillLabel = (name: string, word: string): string => `Your rating for ${name}: ${word}. Change`;
