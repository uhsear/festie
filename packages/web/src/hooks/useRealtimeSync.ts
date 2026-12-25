import { useCallback, useEffect, useRef } from 'react';
import type { Socket } from '@festie/shared/services/socket';
import { useNavigate } from '@tanstack/react-router';
import { useSocket } from '@festie/shared/hooks/useSocket';
import { useCrewRealtime } from '@festie/shared/hooks/useCrewRealtime';
import { useRealtimeStoreSync } from '@festie/shared/hooks/useRealtimeSync';
import { useRevocationRealtime } from '@festie/shared/hooks';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useToast } from '../lib/toastContext';
import { useCrewQuerySink } from './useCrewQuerySink';

export interface UseRealtimeSyncReturn {
  /** The single shared socket, exposed so feature UIs (Live Location) can emit. */
  socket: Socket | null;
}

/**
 * Bridge Socket.IO events to local state. Each event has ONE source of
 * truth — either Zustand (when the data is mirrored in a store) or
 * TanStack Query (for data not modeled in Zustand). We previously
 * invalidated both for every event, causing double-fetches.
 *
 * Source-of-truth decisions:
 *   - profile:updated -> festivalStore (patch in place, else loadProfiles)
 *   - profile:deleted (loaded profiles only) -> festivalStore.loadProfiles
 *   - profile:identity -> festivalStore.loadProfiles and crewStore
 *   - crew:updated / crew:member-joined / crew:member-left -> crewStore
 *   - festival:updated (only for the current festival id) -> festivalStore.selectFestival
 *       (full reload of festival + sets + stages)
 *   - presence:update -> uiStore (no refetch; not returned, so the shell does not
 *       re-render on each join or leave)
 *
 * Bursty events (festival/set bulk edits, rapid pick toggles) are
 * debounced with a 300ms trailing guard so we issue one reload per burst.
 */
export function useRealtimeSync(): UseRealtimeSyncReturn {
  const currentFestivalId = useFestivalStore((state) => state.currentFestivalId);

  const { socket } = useSocket(currentFestivalId || undefined);

  // ── Crew sub-feature realtime (unconditional; matches mobile) ────────────
  // Web crew tabs are TanStack-Query backed, so the sink invalidates query keys
  // (home base is the exception — it applies to the crewStore). Resolve the
  // active crew live so guards reflect the latest open crew.
  // Crew realtime + Live Location/SOS have no build-time switch. The off-lever
  // is server-side: LIVE_LOCATION_ENABLED / SOS_ENABLED in lib/config.ts (both
  // default ON) disable the feature for every client without a rebuild.
  const crewSink = useCrewQuerySink();
  const getActiveCrewId = useCallback(() => useCrewStore.getState().activeCrew?.id ?? null, []);
  const { toast, removeToast } = useToast();
  const sosNotice = useRef<string | void>(undefined);
  useCrewRealtime({
    socket,
    getActiveCrewId,
    sink: crewSink,
    joinRoom: true,
    onSosNotice: (message) => {
      if (sosNotice.current) removeToast(sosNotice.current);
      sosNotice.current = message ? toast(message, 'warning', 0) : undefined;
    },
  });

  // The notice names this account's SOS and crewmate, so it leaves with the account.
  const userId = useAuthStore((state) => state.user?.id);
  useEffect(
    () => () => {
      if (sosNotice.current) removeToast(sosNotice.current);
      sosNotice.current = undefined;
    },
    [userId, removeToast],
  );

  // ── Authorization revocation ─────────────────────────────────────────────
  // session:revoked / crew:access-revoked / crew:member-kicked / festival:deleted / festival:access-revoked. State teardown
  // lives in @festie/shared; only the navigation is web-specific.
  const navigate = useNavigate();
  useRevocationRealtime({
    socket,
    onSessionRevoked: () => {
      void navigate({ to: '/login' });
    },
    onCrewNotice: ({ message }) => toast(message, 'info'),
  });

  useRealtimeStoreSync({ socket });

  return { socket };
}
