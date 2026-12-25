/**
 * What the crew wrap poster says. Money is opt-in: with it off, no string in the result holds an amount or a spender.
 */
import type { CrewWrapData, CrewWrapOverlapPair } from '../types/crewWrap';
import { formatAmount } from './money';
import { artistOf } from './wrap';

interface CrewPosterContent {
  dominant: { value: string; label: string };
  /** "$327.35 split", and the name of who paid the most. Both are '' with money off. */
  split: string;
  spender: string;
  /** The first loved sets. A set with no artist name reads "Unknown artist", never its id. */
  rows: { name: string; end: string }[];
}

const LOVED_ROWS = 3;

/** The top-rated count of the on-screen list. */
export const lovedByLabel = (count: number): string =>
  count === 1 ? 'One of you rated it highly' : `${count} of you rated it highly`;

/** The same count on the poster: "4 of 4". */
export const lovedShareLabel = (count: number, memberCount: number): string => `${count} of ${memberCount}`;

/** "Loved" is the data rule: rated 4 or higher by at least two members. */
export const lovedTogetherLabel = (count: number): string => (count === 1 ? 'set loved together' : 'sets loved together');
export const LOVED_SECTION_LABEL = 'Sets you loved together';

/** The taste pair's count: shared ratings of 4 or higher, not shared picks. */
export const bothLovedLabel = (count: number): string => `${count === 1 ? '1 set' : `${count} sets`} you both loved`;

/** The taste pair, worded once for the posters and the on-screen cards: both names, then the count and up to three set names. */
export const overlapText = (pair: CrewWrapOverlapPair): { value: string; sub: string } => ({
  value: `${pair.aName} + ${pair.bName}`,
  sub: [bothLovedLabel(pair.shared), pair.sharedSets.slice(0, 3).join(', ')].filter(Boolean).join(' \u00b7 '),
});

/** One line for the members who have no card. Null when everyone has one. */
export const othersWithoutTopSetsLabel = (count: number): string | null => {
  if (count === 0) return null;
  return count === 1 ? '1 other has no set rated Good or Fire' : `${count} others have no set rated Good or Fire`;
};

/** Shown in place of the share block until the crew has a set to put on the poster. Not on an archived festival: ratings are closed. */
export const CREW_SHARE_LOCKED = 'You can share a Crew Wrap once two of you rate the same set Good or Fire.';

/** The line under the crew name: festival, crew size and, when there is one, the split total. */
export function crewWrapCaption(festivalName: string, wrap: CrewWrapData): string {
  const members = `${wrap.memberCount} ${wrap.memberCount === 1 ? 'member' : 'members'}`;
  const split = wrap.totalSplit > 0 ? `${formatAmount(wrap.totalSplit, wrap.currency)} split` : null;
  return [festivalName, members, split].filter(Boolean).join(' \u00b7 ');
}

/** What the Crew Wrap tab shows, decided once for web and mobile. `awardRows` is the result of `crewAwardRows`. */
export function crewWrapView(wrap: CrewWrapData, awardRows: readonly unknown[]) {
  const hasMoney = wrap.totalSplit > 0 || wrap.biggestSpender !== null;
  const hasLoved = wrap.setsSeenTogether.length > 0;
  const hasData = wrap.memberCount > 0 && (wrap.topOverlap !== null || hasMoney || hasLoved || awardRows.length > 0);
  const ranked = wrap.perMember.filter((m) => m.topSets.length > 0);
  return {
    hasData,
    // The poster leads with the loved count, so there is nothing to share at zero.
    canShare: hasData && hasLoved,
    hasMoney,
    /** Only members with a top set get a card; `others` is the line for the rest. */
    ranked,
    others: othersWithoutTopSetsLabel(wrap.perMember.length - ranked.length),
  };
}

export function crewPosterContent(wrap: CrewWrapData, { showMoney }: { showMoney: boolean }): CrewPosterContent {
  const count = wrap.setsSeenTogether.length;
  return {
    dominant: { value: String(count), label: lovedTogetherLabel(count) },
    split: showMoney && wrap.totalSplit > 0 ? `${formatAmount(wrap.totalSplit, wrap.currency ?? 'USD')} split` : '',
    spender: (showMoney && wrap.biggestSpender?.name) || '',
    rows: wrap.setsSeenTogether.slice(0, LOVED_ROWS).map((set) => ({ name: artistOf(set), end: lovedShareLabel(set.count, wrap.memberCount) })),
  };
}
