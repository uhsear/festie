import type { WrapResponse } from '@festie/shared/types';
import { buildWrapCards, isWrapUnlocked } from '@festie/shared/utils/wrap';

export const hasCrewWrap = (res: WrapResponse) => (res.crew?.memberCount ?? 0) >= 2;

/**
 * Whether the wrap screen opens on the Crew tab. `prev` is the answer from an earlier load of the same
 * wrap; it is kept, so the refetch on focus never moves the user. Null until the wrap unlocks.
 */
export function decideOpenOnCrew(prev: boolean | null, res: WrapResponse): boolean | null {
  if (prev !== null || !isWrapUnlocked(res.festival)) return prev;
  return buildWrapCards(res).length === 0 && hasCrewWrap(res);
}
