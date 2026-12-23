import { useMemo, useSyncExternalStore } from 'react';
import type { FestivalSet } from '@festie/shared/types';
import { parseStatusKey, resolveFestivalTimeZone, statusKey, type CardSetStatus } from '@festie/shared/utils';
import { useFestivalDataStore } from '@festie/shared/stores';
import { getNow, subscribeInterval } from './useNow';

export { statusKey } from '@festie/shared/utils';

const TICK_MS = 60_000;
const subscribeTick = (listener: () => void) => subscribeInterval(TICK_MS, listener);

/**
 * Computes a set's live status (LIVE / soon / upcoming / later / past / TBA) relative to the current
 * time. It follows the shared 60-second clock (`useNow`'s bucket, which snaps to the real clock on app
 * foreground) but re-renders only when the status a card would show changes. Mirrors the web useSetStatus
 * hook but reads days from mobile's festivalDataStore. The status logic itself is the shared statusKey util.
 */
export function useSetStatus(set: FestivalSet): CardSetStatus {
  const days = useFestivalDataStore((s) => s.days);
  const festival = useFestivalDataStore((s) => s.currentFestival);
  // Validate through the shared resolver so a garbage IANA id can never reach
  // Intl and crash the render (undefined → device-local frame).
  const timeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));

  const getKey = () => statusKey(set, getNow(), days, timeZone, festival);
  const key = useSyncExternalStore(subscribeTick, getKey, getKey);
  return useMemo(() => parseStatusKey(key), [key]);
}
