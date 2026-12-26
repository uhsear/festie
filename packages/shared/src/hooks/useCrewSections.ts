import { useCallback, useEffect, useRef, useState } from 'react';
import { useCrewStore, type CrewSectionErrorKey } from '../stores/crewStore';
import { useUIStore } from '../stores/uiStore';
import { isApiClientError, parseRetryAfterMs } from '../services/errors';

const RETRY_MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 1000;
const RETRY_CAP_MS = 30_000;
// The offline flag clears before the radio is usable, so the reload at reconnect can fail; one more try follows.
export const RECONNECT_RETRY_MS = 5000;

/** 429, 5xx and network failures can clear on their own; 4xx client errors cannot. */
function isTransientError(err: unknown): boolean {
  return isApiClientError(err) && (err.status === 429 || err.status >= 500 || !!err.isNetworkError);
}

/** Retry-After wins (the server's own window); otherwise exponential backoff with jitter. */
export function retryDelayMs(err: unknown, attempt: number): number {
  const serverMs = isApiClientError(err) ? parseRetryAfterMs(err.retryAfter) : null;
  if (serverMs != null) return Math.min(serverMs, RETRY_CAP_MS);
  return Math.min(RETRY_BASE_MS * 2 ** (attempt - 1), RETRY_CAP_MS) * (0.5 + Math.random() * 0.5);
}

/**
 * Runs `fn`, retrying transient failures up to RETRY_MAX_ATTEMPTS total. `isCancelled`
 * is checked after every wait so an unmounted or superseded caller stops retrying.
 */
async function retryTransient<T>(fn: () => Promise<T>, isCancelled: () => boolean): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= RETRY_MAX_ATTEMPTS || !isTransientError(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(err, attempt)));
      if (isCancelled()) throw err;
    }
  }
}

const SECTIONS = [
  { key: 'polls', name: 'polls', loader: 'loadPolls' },
  { key: 'meetingPoints', name: 'meeting points', loader: 'loadMeetingPoints' },
  { key: 'packing', name: 'packing', loader: 'loadPacking' },
  { key: 'rides', name: 'rides', loader: 'loadRides' },
  { key: 'expenses', name: 'expenses', loader: 'loadExpenses' },
  // The status list loads itself. Here it only gets another try after it failed.
  { key: 'statuses', name: 'status', loader: 'loadStatuses' },
] as const;

/**
 * Loads a crew's polls, meeting points, packing list, rides and expenses, each with
 * bounded retry. `error` names the sections still failing, also when another load (a live
 * update, the tab badge) failed after the retries ended; `reload` starts over
 * (a Try again tap, screen focus, app foreground). A failure left over from an offline
 * spell reloads at once when the connection returns. A new crew id or unmount cancels pending retries.
 */
export function useCrewSections(crewId: string | undefined): { error: string | null; reload: () => void } {
  // What the last run left failing. A new run keeps it until it settles, so the message does not flicker.
  const [last, setLast] = useState<{ crewId?: string; running: boolean; failed: CrewSectionErrorKey[] }>({ running: false, failed: [] });
  const sectionErrors = useCrewStore((s) => s.sectionErrors);
  const run = useRef(0);

  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // `afterReconnect` runs get one extra try, scheduled when that run settles, so Retry-After waits are never cut short.
  const load = useCallback((afterReconnect: boolean) => {
    const id = ++run.current;
    clearTimeout(retryTimer.current);
    if (!crewId) {
      setLast({ running: false, failed: [] });
      return;
    }
    const cancelled = () => run.current !== id;
    const s = useCrewStore.getState();
    setLast((prev) => ({
      crewId,
      running: true,
      failed: SECTIONS.map(({ key }) => key).filter((key) => s.sectionErrors[key] || (prev.crewId === crewId && prev.failed.includes(key))),
    }));
    const sections = SECTIONS.filter(({ key }) => key !== 'statuses' || s.sectionErrors.statuses);
    // The store marks a section at its first failure. While this run retries, only its end counts.
    Promise.allSettled(sections.map(({ loader }) => retryTransient(() => s[loader](crewId), cancelled))).then((results) => {
      if (cancelled()) return;
      const failed = sections.filter((_, i) => results[i]?.status === 'rejected').map(({ key }) => key);
      setLast({ crewId, running: false, failed });
      if (afterReconnect && failed.length) retryTimer.current = setTimeout(() => load(false), RECONNECT_RETRY_MS);
    });
  }, [crewId]);

  const reload = useCallback(() => load(false), [load]);

  // A section can also load from its own Try again or a live update. Its name then goes at once, not with the next run.
  useEffect(
    () =>
      useCrewStore.subscribe((now, before) => {
        if (now.sectionErrors === before.sectionErrors) return;
        setLast((prev) => ({ ...prev, failed: prev.failed.filter((key) => !before.sectionErrors[key] || now.sectionErrors[key]) }));
      }),
    [],
  );

  // `last` of another crew says nothing about this one.
  const mine = last.crewId === crewId;
  const names = SECTIONS.filter(({ key }) => mine && (last.failed.includes(key) || (!last.running && sectionErrors[key]))).map(({ name }) => name);
  const error = names.length ? `Failed to load: ${names.join(', ')}` : null;

  useEffect(() => {
    load(false);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- run is a counter, not a DOM ref; cleanup must bump the current value
      run.current++;
      clearTimeout(retryTimer.current);
    };
  }, [load]);

  // Offline, the loaders fail by design; do not leave that failure on screen until the next timed retry.
  const offlineMode = useUIStore((s) => s.offlineMode);
  const wasOffline = useRef(offlineMode);
  useEffect(() => {
    if (wasOffline.current && !offlineMode && error) load(true);
    wasOffline.current = offlineMode;
  }, [offlineMode, error, load]);

  return { error, reload };
}
