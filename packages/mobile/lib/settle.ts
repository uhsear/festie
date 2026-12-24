import type { Priority } from '@festie/shared/types';
import type { ConflictGroup } from '@festie/shared/utils';

/**
 * The clash list while a solved card is held on screen: the saved group keeps its slot. Every live group that
 * shares a set with it is left out, because Keep on a three-way clash passes through a smaller group on its way.
 */
export function holdGroup(groups: ConflictGroup[], held: { group: ConflictGroup; at: number } | null): ConflictGroup[] {
  if (!held) return groups;
  const ids = new Set(held.group.picks.map((p) => p.set.id));
  const rest = groups.filter((g) => !g.picks.some((p) => ids.has(p.set.id)));
  return [...rest.slice(0, held.at), held.group, ...rest.slice(held.at)];
}

type Picks = Record<string, Priority> | null;

/** The one pick that came back after it left the list, or null. Many new ids at once are a bulk add or a refresh. */
export function returnedPick(left: readonly string[], before: Picks, after: Picks): string | null {
  if (!before || !after) return null;
  const added = Object.keys(after).filter((id) => !before[id]);
  return added.length === 1 && left.includes(added[0]!) ? added[0]! : null;
}
