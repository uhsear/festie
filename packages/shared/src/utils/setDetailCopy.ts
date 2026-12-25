import { COPY } from '../constants/copy';
import { formatTime } from './format';

/** Name shown for a crew member whose profile has no name. */
export const NAMELESS_CREW_MEMBER = 'Crew member';

/** Stage chip text: a set with no stage reads "Stage TBA" here, as on its card. */
export function setDetailStageName(stageName: string | undefined | null): string {
  return stageName || COPY.tba.stage;
}

/** Share sentence for a set, the same on web and mobile. The link travels separately. */
export function setShareText(artistName: string, festivalName?: string | null, startTime?: string | null): string {
  const fest = festivalName ? ` — ${festivalName}` : '';
  const time = startTime ? ` at ${formatTime(startTime)}` : '';
  return `Catch ${artistName}${fest}${time} 🎶`;
}

/**
 * Heading of the "who picked this" block. `going` counts named picks; `total` is the anonymous count; `over` is a festival that has ended or is archived.
 * The counts include maybes, so no wording may claim that anyone is going.
 */
export function whoGoingTitle(opts: { inCrew?: boolean; going: number; total: number; over?: boolean }): string {
  const { inCrew, going, total, over } = opts;
  if (inCrew) return going > 0 ? 'Your crew' : 'No one in your crew picked this';
  if (going > 0) return `Who picked this (${going})`;
  if (total > 0) return `${total} picked this`;
  return over ? 'Nobody else picked this' : 'Nobody else picked this yet';
}

/**
 * Sentence under the "who picked this" heading when there is no row to list, else null.
 * A non-zero `total` with no rows means the picks are anonymous counts, so say how to see who.
 * Null once the festival is over: nobody plans to see the set any more.
 */
export function whoGoingEmptyLine(opts: { going: number; total: number; over?: boolean }): string | null {
  if (opts.over || opts.going > 0) return null;
  return opts.total > 0 ? 'Join a crew to see who.' : 'When friends pick this set, they show up here.';
}
