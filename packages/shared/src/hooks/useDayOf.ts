import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { Crew, FestivalDay } from '../types';
import { crewForFestival, defaultCrewId } from '../utils/crewFestival';
import { useCurrentFestivalCrew } from './useActiveCrew';
import { useActiveSos } from './useActiveSos';
import { selectActiveMeet, selectCrewWhereabouts, type ActiveMeet, type CrewWhereabout } from '../utils/dayOf';
import { selectCrewFaces, type CrewFace, type SelectCrewFacesInput } from '../utils/crewFaces';
import { isFestivalArchived } from '../utils/festivalArchive';
import { isFestivalOver } from '../utils/festivalTime';

export * from './useActiveSos';
export * from './useWrapUpBalance';

export interface CrewDayOf {
  crew: Crew | null;
  whereabouts: CrewWhereabout[];
  meet: ActiveMeet | null;
  /** `ready` once the user's crews are known (or there is no user). Show "start a crew" only then. */
  crewStatus: 'loading' | 'failed' | 'ready';
  /** Retry the crew load after `failed`. */
  retryCrews: () => void;
}

/**
 * Crew data for the day-of Now surface: who is where, and where to meet.
 * Selects the user's crew of the selected festival when none is open, then
 * refreshes statuses and meeting points for it. Offline, the persisted
 * crewStore copy keeps rendering. A crew of another festival is never shown: the
 * result has no crew, so the Now surface offers to start one for this festival.
 * `openFestivalCrew: false` only reads, for a part of a screen that shows whichever crew is open.
 */
export function useCrewDayOf(
  nowMs: number,
  days: ReadonlyArray<FestivalDay>,
  timeZone?: string,
  openFestivalCrew = true,
): CrewDayOf {
  const user = useAuthStore((s) => s.user);
  const crews = useCrewStore((s) => s.crews);
  const crew = useCurrentFestivalCrew();
  const festivalId = useFestivalStore((s) => s.currentFestival?.id ?? s.currentFestivalId);
  const crewLoading = useCrewStore((s) => s.crewLoading);
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const statuses = useCrewStore((s) => s.crewStatuses);
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const peers = useLiveLocationStore((s) => s.peers);
  const lostContact = useLiveLocationStore((s) => s.lostContact);
  const sos = useActiveSos();

  // A cold deep link lands here before any crew screen has loaded crews; load them so "no crew" is a fact, not a gap.
  const [crewsLoad, setCrewsLoad] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const userId = user?.id;
  useEffect(() => {
    if (!userId || useCrewStore.getState().crews.length > 0) return;
    let cancelled = false;
    setCrewsLoad('loading');
    useCrewStore
      .getState()
      .loadCrews()
      .then(() => !cancelled && setCrewsLoad('ready'))
      .catch(() => !cancelled && setCrewsLoad('failed'));
    return () => {
      cancelled = true;
    };
  }, [userId, loadAttempt]);
  const retryCrews = useCallback(() => setLoadAttempt((n) => n + 1), []);
  const crewStatus = !user || crew || crews.length > 0 ? 'ready' : crewsLoad;

  // No festival chosen yet: open the first crew, as the crew screen does.
  const festivalCrewId = festivalId ? crewForFestival(crews, null, { id: festivalId })?.id : defaultCrewId(crews, null);
  // Auto-select each crew once: crewLoading is a dep, so a failed select would otherwise retry forever.
  const autoSelectedId = useRef<string | null>(null);
  useEffect(() => {
    if (crew) {
      autoSelectedId.current = null;
      return;
    }
    // A pending select of another crew (a join landing) clears activeCrew; do not override it with this one.
    if (!openFestivalCrew || !user || !festivalCrewId || crewLoading || autoSelectedId.current === festivalCrewId) return;
    autoSelectedId.current = festivalCrewId;
    useCrewStore.getState().selectCrew(festivalCrewId).catch(() => {});
  }, [openFestivalCrew, user, crew, festivalCrewId, crewLoading]);

  const crewId = user ? crew?.id : undefined;
  useEffect(() => {
    if (!crewId) return;
    // Failures keep the persisted copy; the store records the error itself.
    const store = useCrewStore.getState();
    store.loadStatuses(crewId).catch(() => {});
    store.loadMeetingPoints(crewId).catch(() => {});
  }, [crewId]);

  return useMemo(() => {
    if (!user || !crew) return { crew: null, whereabouts: [], meet: null, crewStatus, retryCrews };
    const members = crewMembers.length ? crewMembers : crew.members || [];
    return {
      crew,
      whereabouts: selectCrewWhereabouts({
        members,
        statuses,
        peers,
        lostContact,
        sos,
        meetingPoints,
        selfUserId: user.id,
        nowMs,
      }),
      meet: selectActiveMeet({ meetingPoints, crew, days, nowMs, timeZone }),
      crewStatus,
      retryCrews,
    };
  }, [user, crew, crewMembers, statuses, peers, lostContact, sos, meetingPoints, nowMs, days, timeZone, crewStatus, retryCrews]);
}

/**
 * Pull-to-refresh for the day-of surface: set times and crew positions change during the day,
 * so it reloads the festival, then the crew's day-of data. Never rejects.
 */
export async function refreshDayOf(
  festivalId: string,
  crewId: string | undefined,
  crewStatus: CrewDayOf['crewStatus'],
  retryCrews: () => void,
): Promise<void> {
  try {
    await useFestivalStore.getState().selectFestival(festivalId);
  } catch {
    // The persisted copy keeps rendering; FreshnessChip shows how old it is.
  }
  if (crewId) {
    const store = useCrewStore.getState();
    await Promise.allSettled([store.loadStatuses(crewId), store.loadMeetingPoints(crewId)]);
  } else if (crewStatus === 'failed') retryCrews();
}

/**
 * The crew hub's face row: each crewmate with their stage and a walk or last-seen caption.
 * Empty once the festival is over or archived, unless someone still shares a live location or has an SOS.
 * It never opens a crew: that would replace a crew of another festival the user just chose.
 */
export function useCrewFaces(
  nowMs: number,
  days: ReadonlyArray<FestivalDay>,
  viewer: SelectCrewFacesInput['viewer'],
  timeZone?: string,
): CrewFace[] {
  const { whereabouts } = useCrewDayOf(nowMs, days, timeZone, false);
  const peers = useLiveLocationStore((s) => s.peers);
  const stages = useFestivalStore((s) => s.stages);
  const festival = useFestivalStore((s) => s.currentFestival);
  return useMemo(() => {
    const ended = isFestivalArchived(festival) || isFestivalOver(festival, days, new Date(nowMs));
    if (ended && !whereabouts.some((w) => w.sos || w.live)) return [];
    return selectCrewFaces({ whereabouts, peers, stages, viewer, nowMs });
  }, [festival, days, whereabouts, peers, stages, viewer, nowMs]);
}
