// What sign-out must clear. Apart from ratings.ts, which re-exports clearRatingsCache, so the first page load holds no rating calls.

export const cache = new Map<string, { at: number; promise: Promise<unknown> }>();

/** Your rating of one set; a null rating is a cleared or missing one. */
export interface MyRating { rating: number | null; note?: string | null; festivalId?: string }

/**
 * Your ratings by set id, for the phone, which has no query cache. `saved` is what the server holds, `unsent` a write
 * that was queued, `savedAt` the write count when a write reached `saved`. Sign-out swaps the object, so a call still on
 * its way then writes to the old one.
 */
const noRatings = () => ({ saved: new Map<string, MyRating>(), unsent: new Map<string, MyRating>(), savedAt: new Map<string, number>() });
export let mine = noRatings();

export function clearRatingsCache(): void {
  cache.clear();
  mine = noRatings();
}
