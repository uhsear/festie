// The SOS list of the open crew. The app-wide banner needs it on the first page load, so it lives apart from useDayOf.ts,
// which re-exports it and holds the rest of the day-of crew data.
import { useEffect, useMemo } from 'react';
import { useAuthStore } from '../stores/authStore';
import { followFestivalCrew, useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useSosSeenAck } from './useSosSeenAck';
import type { SosEntry } from '../types';
import { selectActiveSos } from '../utils/nowNext';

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
