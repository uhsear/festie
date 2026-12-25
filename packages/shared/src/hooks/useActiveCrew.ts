import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiClientError, mapErrorToUserMessage } from '../services/errors';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useUIStore } from '../stores/uiStore';
import { RECONNECT_RETRY_MS } from './useCrewSections';
import type { Crew } from '../types';
import {
  crewForFestival,
  crewFestivalName,
  crewScreenStatus,
  defaultCrewId,
  type CrewScreenStatus,
} from '../utils/crewFestival';

const LOAD_FAILED = 'Something went wrong. Try again.';

// A crew fetched this recently is fresh enough on screen; the realtime socket (useRealtimeSync) reloads it on change.
const REVALIDATE_TTL_MS = 60_000;
// Module-level so a route remount (tab switch) does not refetch the crew it fetched seconds ago.
const lastFetchedAt = new Map<string, number>();

// A fetch before this moment came from a persisted cold-start copy, not from this session's server read.
const SESSION_START = Date.now();

/**
 * True when the crew was fetched in the last TTL: by this hook, or by any other caller of
 * selectCrew (the store stamps `_cachedAt` on every successful select).
 */
function fetchedRecently(id: string): boolean {
  const { _cachedAt, _cachedCrewId } = useCrewStore.getState();
  const stored = _cachedCrewId === id && _cachedAt !== null && _cachedAt >= SESSION_START ? _cachedAt : 0;
  const last = Math.max(lastFetchedAt.get(id) ?? 0, stored);
  return last > 0 && Date.now() - last < REVALIDATE_TTL_MS;
}

/** Forget every fetch stamp. Tests call this between cases. */
export function resetCrewRevalidation(): void {
  lastFetchedAt.clear();
}

/**
 * The crew a crew screen shows. Loads the crews once, selects the crew of the selected
 * festival (else the first) when none is open, and reports what to render (skeleton, error card, "No crew yet").
 */
export function useActiveCrew(): {
  status: CrewScreenStatus;
  crew: Crew | null;
  crews: Crew[];
  /** Why this hook's own load failed, in user words (offline, server, generic); null when it has not failed. */
  error: string | null;
  /** True when a cached crew is on screen but its refetch failed, so the roster may be out of date. */
  stale: boolean;
  retry: () => void;
} {
  const user = useAuthStore((s) => s.user);
  const crews = useCrewStore((s) => s.crews);
  const crew = useCrewStore((s) => s.activeCrew);
  const crewLoading = useCrewStore((s) => s.crewLoading);
  const festivalId = useFestivalStore((s) => s.currentFestival?.id);
  // Only this hook's own load and select failures count. crewStore.error is also
  // written by createCrew and joinByCode, which must not turn "No crew yet" into an error card.
  const [failure, setFailure] = useState<string | null>(null);
  const track = useCallback((p: Promise<unknown>) => {
    p.then(
      () => setFailure(null),
      // A raw exception message never reaches the screen: only API failures say offline or server.
      (err: unknown) => setFailure(isApiClientError(err) ? mapErrorToUserMessage(err, LOAD_FAILED) : LOAD_FAILED),
    );
  }, []);

  // Select a crew and stamp it fresh. A failed fetch drops the stamp so the next mount retries.
  const fetchCrew = useCallback(
    (id: string) => {
      lastFetchedAt.set(id, Date.now());
      track(
        useCrewStore
          .getState()
          .selectCrew(id)
          .catch((err: unknown) => {
            lastFetchedAt.delete(id);
            throw err;
          }),
      );
    },
    [track],
  );

  const requestedLoad = useRef(false);
  useEffect(() => {
    if (!user) {
      requestedLoad.current = false;
      lastFetchedAt.clear();
      return;
    }
    if (requestedLoad.current || crews.length > 0 || crewLoading) return;
    requestedLoad.current = true;
    track(useCrewStore.getState().loadCrews());
  }, [user, crews.length, crewLoading, track]);

  // Skip an offline-join placeholder: it has no server crew to select until the join replays.
  const currentFestivalId = useFestivalStore((s) => s.currentFestival?.id ?? s.currentFestivalId);
  const openCrewId = defaultCrewId(crews, currentFestivalId);
  // Auto-select each crew once: crewLoading is a dep, so a failed select would otherwise retry forever.
  const autoSelectedId = useRef<string | null>(null);
  useEffect(() => {
    if (crew) {
      autoSelectedId.current = null;
      return;
    }
    // A pending select of another crew clears activeCrew; do not override it with the first crew.
    // The store value too: another mount of this hook can start the same select in this pass.
    if (!user || !openCrewId || crewLoading || useCrewStore.getState().crewLoading || autoSelectedId.current === openCrewId) return;
    autoSelectedId.current = openCrewId;
    fetchCrew(openCrewId);
  }, [user, crew, openCrewId, crewLoading, fetchCrew]);

  // A persisted activeCrew is a cold-start read cache; refetch it so members who joined while this
  // device was closed appear, at most once per crew per TTL. selectCrew keeps same-crew data on screen.
  const revalidatedId = useRef<string | null>(null);
  const activeId = crew?.id;
  useEffect(() => {
    if (!user || !activeId || revalidatedId.current === activeId) return;
    if (fetchedRecently(activeId)) return;
    // Wait out a load in flight (the crew list, or a select): crewLoading is a dep, so this runs again when it ends.
    // A finished select stamps the crew fresh, so only a list load that began before this screen mounted leads to a refetch.
    if (crewLoading) return;
    revalidatedId.current = activeId;
    fetchCrew(activeId);
  }, [user, activeId, crewLoading, fetchCrew]);

  const retry = useCallback(() => {
    const store = useCrewStore.getState();
    const openId = store.activeCrew?.id ?? defaultCrewId(store.crews, useFestivalStore.getState().currentFestivalId);
    if (openId) fetchCrew(openId);
    else track(store.loadCrews());
  }, [track, fetchCrew]);

  // Offline the load fails by design. Try once more after the connection returns, so the note does not
  // stay until Try again. The wait lets the radio settle; a second failure keeps `failure`, so this cannot loop.
  const offlineMode = useUIStore((s) => s.offlineMode);
  useEffect(() => {
    if (offlineMode || failure === null) return;
    const id = setTimeout(retry, RECONNECT_RETRY_MS);
    return () => clearTimeout(id);
  }, [offlineMode, failure, retry]);

  return {
    status: crewScreenStatus({
      hasActiveCrew: !!crew,
      crewCount: crews.length,
      joiningOnly: crews.length > 0 && !openCrewId,
      loading: crewLoading,
      error: failure,
    }),
    crew,
    crews,
    error: failure,
    stale: !!crew && failure !== null,
    retry,
  };
}

/**
 * The open crew when it belongs to the selected festival, else null. Festival-scoped
 * surfaces (Now, set detail) read this so a crew of another festival never shows under
 * the selected one. It only reads: followFestivalCrew and useActiveCrew open the crew.
 */
export function useCurrentFestivalCrew(): Crew | null {
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const festivalId = useFestivalStore((s) => s.currentFestival?.id ?? s.currentFestivalId);
  return activeCrew && (!activeCrew.festivalId || activeCrew.festivalId === festivalId) ? activeCrew : null;
}

/**
 * The crew a festival-scoped screen (map, compare, crew plan) shows. The selected festival
 * follows the Lineup tab, so the active crew can belong to another festival. When the user
 * has a crew for the selected festival, this selects it (once per crew) so its members and
 * meeting points load. `crew` is null until that crew is the active one, so layers never
 * mix two crews. `status` is `none` when no crew fits the selected festival, and
 * `otherFestivalName` then names the active crew's festival. The screen never switches
 * the festival to fit a crew: the festival picker owns that choice.
 * Pass `focused: false` while a tab stays mounted out of sight, or it replaces the crew the
 * user chose on another tab.
 */
export function useFestivalCrew(focused = true): {
  status: CrewScreenStatus;
  crew: Crew | null;
  festivalName: string | null;
  hasCrews: boolean;
  otherFestivalName: string | null;
  retry: () => void;
} {
  const { status, crew: activeCrew, crews, retry } = useActiveCrew();
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivals = useFestivalStore((s) => s.festivals);
  const match = crewForFestival(crews, activeCrew, currentFestival);
  const matchId = match?.id;
  const activeId = activeCrew?.id;
  const crewLoading = useCrewStore((s) => s.crewLoading);

  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!focused || matchId === activeId) {
      requested.current = null;
      return;
    }
    if (!matchId || requested.current === matchId) return;
    // The store value too: useActiveCrew's effects run first and can start a select in this same pass.
    if (crewLoading || useCrewStore.getState().crewLoading) return;
    requested.current = matchId;
    useCrewStore
      .getState()
      .selectCrew(matchId)
      .catch((err) => console.warn('could not switch to the crew for this festival', err));
  }, [focused, matchId, activeId, crewLoading]);

  const open = !!match && match.id === activeId;
  let fitted = status;
  if (status === 'ready' && currentFestival && !open) fitted = match ? 'loading' : 'none';
  return {
    status: fitted,
    crew: open ? match : null,
    festivalName: currentFestival?.name ?? null,
    hasCrews: crews.length > 0,
    otherFestivalName: !match && activeCrew ? crewFestivalName(activeCrew, festivals, currentFestival) : null,
    retry,
  };
}

/** The crew the map shows layers for, and the other festival's name when none fits. */
export function useMapCrew(focused = true): { crew: Crew | null; otherFestivalName: string | null } {
  const { crew, otherFestivalName } = useFestivalCrew(focused);
  return { crew, otherFestivalName };
}
