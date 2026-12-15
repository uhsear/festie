/**
 * What the crew wrap poster says. Money is opt-in: with it off, no string in
 * the result holds an amount, and the biggest-spender spotlight is replaced by
 * the crew's top set.
 */
import type { CrewWrapData, CrewWrapSeenTogether } from '../types/crewWrap';
import { formatAmount } from './money';
import { artistOf } from './wrap';

interface CrewPosterContent {
  dominant: { value: string; label: string };
  /** Null when there is no result: the poster leaves the block out rather than print a prompt. */
  spotlight: { label: string; value: string; sub?: string } | null;
  stats: { label: string; value: string }[];
  /** Named rows: a set with no artist name reads "Unknown artist", never its id. */
  seenTogether: (Omit<CrewWrapSeenTogether, 'artist'> & { artist: string })[];
}

/**
 * The poster body below the 520 px dominant block is 846 px tall. Two superlatives, the stat tiles and
 * three rows of 80 px fit with about 55 px to spare; five rows ran 100 px into the footer.
 */
const SEEN_TOGETHER_ROWS = 3;

/** Poster line for a crew with no set that two members both rated 4 or higher. */
export const CREW_POSTER_NO_SEEN = 'No sets two of you both rated 4 or higher yet.';

/** The top-rated count, worded once for the poster rows, the spotlight and the on-screen list. */
export const lovedByLabel = (count: number): string =>
  count === 1 ? 'One of you rated it highly' : `${count} of you rated it highly`;

const namedRows = (rows: CrewWrapSeenTogether[]) => rows.map((r) => ({ ...r, artist: artistOf(r) }));

export function crewPosterContent(wrap: CrewWrapData, { showMoney }: { showMoney: boolean }): CrewPosterContent {
  const stats = [
    { label: 'Crew', value: String(wrap.memberCount) },
    { label: 'Seen together', value: String(wrap.setsSeenTogether.length) },
  ];
  const currency = wrap.currency ?? 'USD';
  const count = wrap.setsSeenTogether.length;
  const dominant = { value: String(count), label: count === 1 ? 'set loved together' : 'sets loved together' };
  if (showMoney) {
    const spender = wrap.biggestSpender;
    return {
      dominant,
      spotlight: spender
        ? { label: 'Biggest spender', value: spender.name, sub: `fronted ${formatAmount(spender.amount, currency)}` }
        : null,
      stats: [...stats, { label: 'Split', value: formatAmount(wrap.totalSplit, currency) }],
      seenTogether: namedRows(wrap.setsSeenTogether.slice(0, SEEN_TOGETHER_ROWS)),
    };
  }
  const favorite = wrap.setsSeenTogether[0];
  return {
    dominant,
    spotlight: favorite
      ? {
          label: 'Crew top set',
          value: favorite.artist ?? 'A set you all loved',
          sub: lovedByLabel(favorite.count),
        }
      : null,
    stats,
    seenTogether: namedRows(wrap.setsSeenTogether.slice(1, 1 + SEEN_TOGETHER_ROWS)),
  };
}
