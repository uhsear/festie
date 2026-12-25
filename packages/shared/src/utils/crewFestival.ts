// Which crew fits which festival: what the crew store needs on the first page load. crewPlan.ts re-exports it and holds the
// rest, which loads with the crew screens.
import type { Crew, Festival } from '../types/domain';

export type CrewScreenStatus = 'ready' | 'loading' | 'error' | 'none' | 'joining';

/**
 * What a crew screen should render. With crews but none active, the auto-select
 * is about to run, so that case reads as `loading` unless it already failed.
 * `joiningOnly` means every crew is an offline-join placeholder: `joining`.
 */
export function crewScreenStatus(i: {
  hasActiveCrew: boolean;
  crewCount: number;
  joiningOnly?: boolean;
  loading: boolean;
  error: string | null;
}): CrewScreenStatus {
  if (i.hasActiveCrew) return 'ready';
  if (i.joiningOnly) return 'joining';
  if (i.loading) return 'loading';
  if (i.error) return 'error';
  return i.crewCount === 0 ? 'none' : 'loading';
}

/**
 * The festival a crew screen may frame its times with. A crew belongs to one
 * festival, but `currentFestival` follows the schedule tab, so the two can
 * differ. Returning null for a mismatch makes callers fall back to the device
 * zone instead of rendering festival A's meeting times with festival B's zone
 * and days.
 */
export function festivalForCrew<F extends { id: string }>(
  crew: { festivalId?: string | null } | null | undefined,
  currentFestival: F | null | undefined,
): F | null {
  if (!currentFestival) return null;
  return !crew?.festivalId || crew.festivalId === currentFestival.id ? currentFestival : null;
}

/**
 * The crew whose layers the map shows for the selected festival: the active crew when it
 * fits, else another real (not offline-join placeholder) crew of that festival.
 */
export function crewForFestival<C extends { id: string; festivalId?: string | null; _optimistic?: boolean }>(
  crews: C[],
  activeCrew: C | null | undefined,
  festival: { id: string } | null | undefined,
): C | null {
  if (!festival) return null;
  if (activeCrew && festivalForCrew(activeCrew, festival)) return activeCrew;
  return crews.find((c) => !c._optimistic && c.festivalId === festival.id) ?? null;
}

/**
 * The crew a crew screen opens when none is open: the user's crew of the selected festival,
 * else the first real one. Opening crews[0] put a finished festival's crew under a live festival.
 */
export function defaultCrewId<C extends { id: string; festivalId?: string | null; _optimistic?: boolean }>(
  crews: C[],
  festivalId: string | null | undefined,
): string | undefined {
  const real = crews.filter((c) => !c._optimistic);
  return (real.find((c) => !!festivalId && c.festivalId === festivalId) ?? real[0])?.id;
}

/** The crew's festival name from the festival list, else the current festival when it matches. */
export function crewFestivalName(
  crew: Pick<Crew, 'festivalId'> | null,
  festivals: Festival[],
  currentFestival: Festival | null,
): string | null {
  if (!crew?.festivalId) return currentFestival?.name ?? null;
  const listed = festivals.find((f) => f.id === crew.festivalId);
  if (listed) return listed.name;
  return currentFestival?.id === crew.festivalId ? currentFestival.name : null;
}
