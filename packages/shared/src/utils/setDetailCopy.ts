import { COPY } from '../constants/copy';
import { formatTime } from './format';

/** Name shown for a crew member or note author whose profile has no name. */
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

/** Heading of the "who's going" block. `going` counts named picks; `total` is the anonymous count; `over` is an archived festival. */
export function whoGoingTitle(opts: { inCrew?: boolean; going: number; total: number; over?: boolean }): string {
  const { inCrew, going, total, over } = opts;
  // The rows under a crew heading include maybes, so it must not claim anyone is going.
  if (inCrew && going > 0) return 'Your crew';
  if (over) {
    if (inCrew) return 'No one in your crew picked it';
    if (going > 0) return `Who picked it (${going})`;
    return total > 0 ? `${total} picked it` : 'Nobody else picked it';
  }
  if (inCrew) return 'No one in your crew going yet';
  if (going > 0) return `Who's going (${going})`;
  return total > 0 ? `${total} going` : 'Nobody else going yet';
}

/**
 * Sentence under the "who's going" heading when there is no row or note to list, else null.
 * A non-zero `total` with no rows means the picks are anonymous counts, so say how to see who.
 * Null once the festival is archived: nobody can pick the set any more.
 */
export function whoGoingEmptyLine(opts: { going: number; notes: number; total: number; over?: boolean }): string | null {
  if (opts.over || opts.going > 0 || opts.notes > 0) return null;
  return opts.total > 0 ? 'Join a crew to see who.' : 'When friends pick this set, they show up here.';
}
