import { COPY } from '../constants/copy';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { artistDisplayName } from './format';
import { buildFestivalPickConflicts } from './pickConflicts';

export interface CrewPickAddedInput {
  set: FestivalSet;
  priority: Priority;
  /** Every set of the festival, so overlaps resolve. */
  sets: FestivalSet[];
  /** The user's picks before the Add. */
  myPicks: Record<string, Priority>;
  days: FestivalDay[];
  timeZone?: string;
  stages?: ReadonlyArray<Pick<Stage, 'id' | 'latitude' | 'longitude'>>;
  b2bSeparator?: string;
}

/**
 * The toast text for adding a crewmate's pick: "Added X." or, when the new pick
 * clashes with one of yours on any day, "Added X. Clashes with Y." Computed
 * before the write so it never reads the optimistic state.
 */
export function crewPickAddedMessage(input: CrewPickAddedInput): string {
  const { set, priority, sets, myPicks, days, timeZone, stages, b2bSeparator } = input;
  const name = artistDisplayName(set, b2bSeparator);
  const groups = buildFestivalPickConflicts({ sets, myPicks: { ...myPicks, [set.id]: priority }, days, timeZone, stages });
  const others = new Set<string>();
  for (const g of groups) {
    if (!g.picks.some((p) => p.set.id === set.id)) continue;
    for (const p of g.picks) if (p.set.id !== set.id) others.add(artistDisplayName(p.set, b2bSeparator));
  }
  return others.size === 0 ? COPY.crewPickAdded.added(name) : COPY.crewPickAdded.addedClash(name, [...others]);
}
