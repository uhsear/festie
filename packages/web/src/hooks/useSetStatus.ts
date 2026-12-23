import { useMemo, useSyncExternalStore } from 'react';
import { FestivalSet } from '@festie/shared/types';
import { parseStatusKey, resolveFestivalTimeZone, statusKey, type CardSetStatus } from '@festie/shared/utils';
import { useFestivalStore, useFestivalDataStore } from '@festie/shared/stores/festivalStore';

// Status logic now lives in @festie/shared/utils as the single source of truth
// shared with mobile. Re-exported here so existing web imports keep working.
export { getSetStatus } from '@festie/shared/utils';
export type { SetStatus, SetStatusResult } from '@festie/shared/utils';
import { startVisibleInterval } from './useVisibleInterval';

// ── Shared 60s clock ────────────────────────────────────────────────────────
// Previously every SetCard spun up its own 60s setInterval (one per visible
// card = dozens of timers on the cards/timeline views). They now all subscribe
// to a single module-level interval via useSyncExternalStore. The interval only
// runs while at least one consumer is mounted, mirroring the lone nowMs tick in
// routes/timeline.tsx.
const TICK_MS = 60_000;
let _now = Date.now();
const _listeners = new Set<() => void>();
let _stopTimer: (() => void) | null = null;

function tick(): void {
  _now = Date.now();
  for (const listener of _listeners) listener();
}

function subscribe(listener: () => void): () => void {
  _listeners.add(listener);
  if (_stopTimer === null) {
    _now = Date.now();
    // Sleeps while the tab is hidden and ticks once on return, so the clock is current on resume.
    _stopTimer = startVisibleInterval(tick, TICK_MS);
  }
  return () => {
    _listeners.delete(listener);
    if (_listeners.size === 0 && _stopTimer !== null) {
      _stopTimer();
      _stopTimer = null;
    }
  };
}

function getSnapshot(): number {
  return _now;
}

/**
 * Shared clock hook: returns the current time in ms, advanced once every 60s by
 * a single module-level interval shared across all consumers. Use this instead
 * of a per-component setInterval when you only need minute-granularity time.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Hook that computes set status relative to current time.
 * Follows the shared 60-second clock (see useNow) but re-renders only when the
 * status a card would show changes (see the shared statusKey).
 */
export function useSetStatus(set: FestivalSet): CardSetStatus {
  const days = useFestivalStore((s) => s.days);
  const festival = useFestivalDataStore((s) => s.currentFestival);
  // Validate through the shared resolver so a garbage IANA id can never reach
  // Intl and crash the SetCard/timeline render (undefined → device-local frame).
  const timeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));

  const getKey = () => statusKey(set, _now, days, timeZone, festival);
  const key = useSyncExternalStore(subscribe, getKey, getKey);
  return useMemo(() => parseStatusKey(key), [key]);
}
