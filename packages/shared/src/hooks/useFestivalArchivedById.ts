import { useEffect } from 'react';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { isFestivalArchived } from '../utils/festivalArchive';

/**
 * Whether the festival named by id is archived, for screens that open any festival from a link. `undefined` means not
 * known yet: the past festivals list is loading. A failed load reads as false, because the server still refuses the write.
 */
export function useFestivalArchivedById(festivalId: string | undefined): boolean | undefined {
  const known = useFestivalDataStore((s) => {
    if (s.currentFestival?.id === festivalId) return s.currentFestival;
    return s.festivals.find((f) => f.id === festivalId) ?? s.archivedFestivals.find((f) => f.id === festivalId);
  });
  const archivedLoaded = useFestivalDataStore((s) => s.archivedLoaded);
  const loadFailed = useFestivalDataStore((s) => s.archivedError !== null);
  const needsLoad = !!festivalId && !known && !archivedLoaded;

  useEffect(() => {
    if (!needsLoad) return;
    const { archivedLoading, loadArchivedFestivals } = useFestivalDataStore.getState();
    // The store keeps the failure in archivedError, which is read above.
    if (!archivedLoading) loadArchivedFestivals().catch(() => {});
  }, [needsLoad]);

  if (known) return isFestivalArchived(known);
  if (!festivalId) return undefined;
  return archivedLoaded || loadFailed ? false : undefined;
}
