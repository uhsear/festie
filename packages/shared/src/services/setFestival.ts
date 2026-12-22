import { locateSet } from './ratings';
import { useFestivalDataStore } from '../stores/festivalDataStore';

/**
 * Opens the festival a set link points at, unless it is already loaded. Lookup and select errors propagate.
 * The caller passes the select: web shares one request between callers, mobile calls the store directly.
 */
export async function ensureSetFestivalLoaded(
  setId: string,
  select: (festivalId: string) => Promise<void>,
): Promise<void> {
  const { festivalId } = await locateSet(setId);
  // currentFestivalId is set before the festival arrives, so only a loaded festival can be skipped.
  const { currentFestival, days, isLoading } = useFestivalDataStore.getState();
  const alreadyLoaded = currentFestival?.id === festivalId && days.length > 0 && !isLoading;
  if (festivalId && !alreadyLoaded) await select(festivalId);
}
