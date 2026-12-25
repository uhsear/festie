import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import { followFestivalCrew, useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useSosSeenAck } from './useSosSeenAck';
import type { Crew, FestivalDay, SosEntry } from '../types';
import { crewForFestival, defaultCrewId } from '../utils/crewPlan';
import { useCurrentFestivalCrew } from './useActiveCrew';
import {
  selectActiveMeet,
  selectActiveSos,
  selectCrewWhereabouts,
  type ActiveMeet,
  type CrewWhereabout,
} from '../utils/dayOf';
import { selectCrewFaces, type CrewFace, type SelectCrewFacesInput } from '../utils/crewFaces';
import { isFestivalArchived } from '../utils/festivalArchive';
import { isFestivalOver } from '../utils/festivalTime';

/** The server stops listing an SOS this long after it was raised (SOS_ACTIVE_TTL_MS in lib/sos-state.ts). */
const SOS_LIFETIME_MS = 60 * 60_000;
/** The phone clock only picks the moment to ask, and it can be wrong, so the wait is never longer than this. */
const SOS_ASK_WITHIN_MS = 5 * 60_000;
/** The wait after an ask that did not end the SOS: no signal, or a phone clock ahead of the server's. */
const SOS_ASK_AGAIN_MS = 60_000;

/**
 * Takes an SOS off the screen when its hour is over. The server sends no event then, so this asks for the list at that
 * moment and when a hidden tab returns (on the phone, the socket reconnect asks). Only the server's answer removes a card.
 */
function useSosExpiry(crewId: string | null): void {
  const list = useActiveSos();
  useEffect(() => {
    if (!crewId || list.length === 0) return;
    let timer: ReturnType<typeof setTimeout>;
    const ask = () => {
      clearTimeout(timer);
      timer = setTimeout(ask, SOS_ASK_AGAIN_MS);
      void useLiveLocationStore.getState().loadActiveSos(crewId);
    };
    // A second more, so the server's own hour is over too.
    const left = Math.min(...list.map((entry) => Date.parse(entry.raisedAt))) + SOS_LIFETIME_MS + 1_000 - Date.now();
    timer = setTimeout(ask, left > 0 ? Math.min(left, SOS_ASK_WITHIN_MS) : SOS_ASK_AGAIN_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') ask();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [crewId, list]);
}

/**
 * Keeps the live-location store scoped to the active crew app-wide, and the active crew
 * on the selected festival (see followFestivalCrew). The store
 * drops SOS and peer events for any other crew, so scoping it only while the
 * crew map is open lost SOS after leaving that screen or switching crews.
 * Mount once, where the app-wide SOS banner lives.
 */
export function useLiveLocationCrewSync(): void {
  const crewId = useCrewStore((s) => s.activeCrew?.id ?? null);
  const festivalId = useFestivalStore((s) => s.currentFestivalId);
  useEffect(() => {
    followFestivalCrew();
  }, [festivalId]);
  useEffect(() => {
    const store = useLiveLocationStore.getState();
    store.setActiveCrew(crewId);
    if (crewId) void store.loadActiveSos(crewId);
  }, [crewId]);
  useSosExpiry(crewId);
  useSosSeenAck();
}

/** Active SOS entries for the open crew, newest first. Empty for guests. */
export function useActiveSos(): SosEntry[] {
  const user = useAuthStore((s) => s.user);
  const crewId = useCrewStore((s) => s.activeCrew?.id ?? null);
  const list = useLiveLocationStore((s) => s.activeSosList);
  return useMemo(() => (user ? selectActiveSos(list, crewId) : []), [user, list, crewId]);
}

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
 * My balance for the crew wrap-up card, loaded once the festival is over.
 * "All settled up" is only true once this crew's balances loaded, so `balance` stays null until then.
 */
export function useWrapUpBalance(
  crewId: string | undefined,
  after: boolean,
  userId: string | undefined,
): { balance: number | null; balanceLoad: 'loading' | 'failed' | 'ready' } {
  const expenseBalances = useCrewStore((s) => s.expenseBalances);
  const [loaded, setLoaded] = useState<{ crewId: string; status: 'ready' | 'failed' } | null>(null);
  const balanceLoad = loaded && loaded.crewId === crewId ? loaded.status : 'loading';
  const balance = balanceLoad === 'ready' ? (expenseBalances.find((b) => b.userId === userId)?.balance ?? 0) : null;

  useEffect(() => {
    if (!after || !crewId) return;
    let cancelled = false;
    useCrewStore
      .getState()
      .loadExpenses(crewId)
      .then(() => !cancelled && setLoaded({ crewId, status: 'ready' }))
      .catch(() => !cancelled && setLoaded({ crewId, status: 'failed' }));
    return () => {
      cancelled = true;
    };
  }, [after, crewId]);

  return { balance, balanceLoad };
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
