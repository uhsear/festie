// Apart from lib/pushTargetPath, so the first script does not carry the inbox row targets that only /inbox uses.
import { useFestivalStore } from '@festie/shared/stores';

/** Selects the festival a push is about, unless it is already open. The server decides who may load it. */
export function openPushFestival(festivalId: string): void {
  const store = useFestivalStore.getState();
  // The id moves before the data loads, so the festival is open only when both match.
  if (store.currentFestivalId === festivalId && store.currentFestival?.id === festivalId) return;
  (async () => {
    if (!store.festivals?.length) await store.loadFestivals();
    await useFestivalStore.getState().selectFestival(festivalId);
  })().catch((e: unknown) => console.warn('Could not open the festival from the notification', e));
}
