import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Socket } from '../services/socket';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useCrewStore } from '../stores/crewStore';
import { useNotificationPrefsStore } from '../stores/notificationPrefsStore';
import { useModerationStore } from '../stores/moderationStore';
import type {
  ProfileUpdatedPayload,
  ProfileDeletedPayload,
  FestivalCreatedPayload,
  FestivalIdPayload,
  PresenceUpdatePayload,
  PresenceDeltaPayload,
  CrewUpdatedPayload,
  CrewMemberEventPayload,
  CrewStatusUpdatedPayload,
  ServerToClientEvents,
} from '../types/socket-events';

const RECONNECT_FESTIVAL_RELOAD_GAP_MS = 60_000;
// How long a foreground backfill waits for the socket before it reads without it.
const BACKFILL_RECONNECT_WAIT_MS = 2000;

interface UseRealtimeStoreSyncOptions {
  socket: Socket | null;
  /**
   * Emit `join:festival` on connect (and now, if already connected), and again
   * when a crew opens or the user gets a profile after the join failed or the server
   * ended the socket. Web leaves this off because useSocket owns the festival room there; mobile builds its
   * own socket and sets it.
   */
  joinFestival?: boolean;
}

interface UseRealtimeStoreSyncReturn {
  /** Debounced re-read of festival, profiles and crews, for a foreground return. It waits briefly for a reconnecting socket. */
  backfill: () => void;
}

// Coalesces bursty socket events into one store reload per key (300ms trailing).
function createReloaders() {
  const timers: Record<string, ReturnType<typeof setTimeout>> = {};
  const schedule = (key: string, fn: () => void, delay = 300) => {
    if (timers[key]) clearTimeout(timers[key]);
    timers[key] = setTimeout(() => {
      delete timers[key];
      fn();
    }, delay);
  };

  const cancel = (key: string) => {
    clearTimeout(timers[key]);
    delete timers[key];
  };
  // selectFestival reads the profiles too, but only for a signed-in user. One pending festival reload then covers both.
  const festivalReadsProfiles = () => !!useAuthStore.getState().user;

  const reloadProfiles = (delay?: number) => {
    const festivalId = useFestivalDataStore.getState().currentFestivalId;
    if (!festivalId) return;
    if (`festival:${festivalId}` in timers && festivalReadsProfiles()) {
      reloadFestival(delay);
      return;
    }
    schedule(
      `profiles:${festivalId}`,
      () => {
        useFestivalDataStore
          .getState()
          .loadProfiles(festivalId)
          .catch(() => {});
      },
      delay,
    );
  };

  const reloadFestival = (delay?: number) => {
    const festivalId = useFestivalDataStore.getState().currentFestivalId;
    if (!festivalId) return;
    if (festivalReadsProfiles()) cancel(`profiles:${festivalId}`);
    schedule(
      `festival:${festivalId}`,
      () => {
        useFestivalDataStore
          .getState()
          .selectFestival(festivalId)
          // It resolves when only its profile read failed, and rejects before that read when the festival read failed.
          .then(
            () => useFestivalDataStore.getState().refreshFailed,
            () => true,
          )
          .then((profilesMissed) => {
            if (profilesMissed && festivalReadsProfiles()) reloadProfiles();
          });
      },
      delay,
    );
  };

  const reloadFestivals = () => {
    schedule('festivals', () => {
      useFestivalDataStore
        .getState()
        .loadFestivals()
        .catch(() => {});
    });
  };

  const reloadCrews = (crewId?: string, delay?: number) => {
    schedule(
      'crews',
      () => {
        const { activeCrew, loadCrews, refreshCrews } = useCrewStore.getState();
        // An event of a crew that is not open changes the list only.
        const reload = crewId && crewId !== activeCrew?.id ? loadCrews : refreshCrews;
        reload().catch(() => {});
      },
      delay,
    );
  };

  const cancelAll = () => Object.keys(timers).forEach(cancel);

  return { reloadProfiles, reloadFestival, reloadFestivals, reloadCrews, cancelAll };
}

/**
 * Bridge Socket.IO festival/profile/crew events to the shared stores. One owner
 * for web and mobile; each event has one source of truth:
 *   - profile:created (own, made on another device) -> festivalDataStore profile reload
 *   - profile:updated -> festivalDataStore (patch in place, else reload)
 *   - profile:deleted (loaded profiles only) -> festivalDataStore profile reload
 *   - profile:identity -> festivalDataStore profile reload and crewStore reload
 *   - crew:updated / crew:member-* -> crewStore reload; crew:status-updated patches it
 *   - festival:created -> festival picker list reload
 *   - festival:updated (current festival only) -> full festival reload
 *   - presence:update / presence:delta -> uiStore (no refetch)
 * Crew sub-feature, live-location and revocation events live in their own hooks.
 */
export function useRealtimeStoreSync({
  socket,
  joinFestival = false,
}: UseRealtimeStoreSyncOptions): UseRealtimeStoreSyncReturn {
  const reloaders = useMemo(createReloaders, []);
  // Set while a socket that was connected is down: its next connect re-reads the same data after the room join.
  const reconnectingRef = useRef(false);
  // End of the current backfill wait, so a socket replaced during the wait does not lose the backfill.
  const backfillDueRef = useRef(0);
  const backfill = useCallback(() => {
    const delay = reconnectingRef.current ? BACKFILL_RECONNECT_WAIT_MS : undefined;
    backfillDueRef.current = delay ? Date.now() + delay : 0;
    reloaders.reloadFestival(delay);
    reloaders.reloadProfiles(delay);
    reloaders.reloadCrews(undefined, delay);
    useNotificationPrefsStore.getState().syncTimeZone();
  }, [reloaders]);

  // Browser foreground return (native apps call `backfill` from AppState): re-pin quiet hours to the device zone.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') useNotificationPrefsStore.getState().syncTimeZone();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const { reloadProfiles, reloadFestival, reloadFestivals, reloadCrews, cancelAll } = reloaders;
    const { setConnected, setOnlineUsers, addOnlineUser, removeOnlineUser } = useUIStore.getState();

    // Patch a single profile's picks in place from the socket payload (the full picks map, or a delta
    // for crew sockets that joined with profileDelta); fall back to a full /profiles refetch only
    // when the profile isn't loaded yet (a brand-new joiner).
    const patchOrReload = (data: ProfileUpdatedPayload) => {
      const patched = useFestivalDataStore.getState().applyProfilePatch({
        profileId: data?.profileId,
        picks: data?.picks,
        picksDelta: data?.picksDelta,
        prevUpdatedAt: data?.prevUpdatedAt,
        picksCount: data?.picksCount,
        notes: data?.notes,
        updatedAt: data?.updatedAt,
        interestsChanged: data?.interestsChanged,
      });
      if (!patched) reloadProfiles();
    };

    const handleProfileUpdated = (data: ProfileUpdatedPayload) => patchOrReload(data);
    // The same person joined the open festival on another device. A crewmate's new profile needs no reload here.
    const handleProfileCreated: ServerToClientEvents['profile:created'] = (data) => {
      const { currentFestivalId, currentProfile } = useFestivalDataStore.getState();
      if (data?.festivalId === currentFestivalId && !currentProfile) reloadProfiles();
    };
    // Profiles carry the avatar, crew members the display name, so both reload.
    const handleProfileIdentity: ServerToClientEvents['profile:identity'] = (data) => {
      if (data?.festivalId !== useFestivalDataStore.getState().currentFestivalId) return;
      reloadProfiles();
      reloadCrews();
    };
    // Goes to the whole festival room: only a client that shows the profile re-reads, not every one.
    const handleProfileDeleted = (data: ProfileDeletedPayload) => {
      const { currentFestivalId, allProfiles } = useFestivalDataStore.getState();
      if (data?.festivalId !== currentFestivalId) return;
      if (allProfiles.some((p) => p.id === data.profileId)) reloadProfiles();
    };

    const handleCrewUpdated = (data: CrewUpdatedPayload) => reloadCrews(data?.crewId ?? data?.id);
    const handleCrewMemberAdded = (data: CrewMemberEventPayload) => reloadCrews(data?.crewId);
    const handleCrewMemberRemoved = (data: CrewMemberEventPayload) => reloadCrews(data?.crewId);

    // A crewmate's last-synced status changed. Apply it only for the open crew so a
    // background crew never mutates the visible list; the store is last-write-wins.
    const handleCrewStatusUpdated = (data: CrewStatusUpdatedPayload) => {
      const row = data?.status;
      if (!row) return;
      // The room broadcast reaches the blocker too, so the client drops a blocked user's status.
      if (useModerationStore.getState().isBlocked(row.user_id)) return;
      const activeId = useCrewStore.getState().activeCrew?.id ?? null;
      if (!activeId || row.crew_id !== activeId) return;
      useCrewStore.getState().applyStatusUpdate(row);
    };

    const handleFestivalUpdated = (data: FestivalIdPayload) => {
      if (data?.id === useFestivalDataStore.getState().currentFestivalId) reloadFestival();
    };
    // A new festival changes the picker list only; no festival is open on its account.
    const handleFestivalCreated = (_data: FestivalCreatedPayload) => reloadFestivals();

    const toOnlineUser = (u: PresenceDeltaPayload['online'][number]) => ({ id: u.userId, name: u.username, avatar: u.avatarUrl, status: 'online' as const });

    const handlePresenceUpdate = (data: PresenceUpdatePayload) => {
      if (data.festivalId && data.festivalId !== useFestivalDataStore.getState().currentFestivalId) return;
      if (data.online) setOnlineUsers(data.online.map(toOnlineUser));
    };

    // Sent instead of the full list to clients that join with presenceDelta: true.
    const handlePresenceDelta = (data: PresenceDeltaPayload) => {
      if (data.festivalId !== useFestivalDataStore.getState().currentFestivalId) return;
      data.offline.forEach(removeOnlineUser);
      data.online.map(toOnlineUser).forEach(addOnlineUser);
    };

    // The server refuses join:festival without a festival profile and keeps the socket in the user room only.
    // An older server drops it after 5 s, and socket.io does not reconnect after a server disconnect. A first pick, or creating or joining a
    // crew, makes the profile, so a new profile or a newly opened crew tries again. The profile is
    // compared by id: an offline join shows a placeholder first, which the server does not know yet.
    let joinFailed = false;
    const openCrewId = () => useCrewStore.getState().activeCrew?.id;
    const ownProfileId = () => useFestivalDataStore.getState().currentProfile?.id;
    const emitJoinFestival = () => {
      const festivalId = useFestivalDataStore.getState().currentFestivalId;
      if (!joinFestival || !festivalId) return;
      const crewAtJoin = openCrewId();
      const profileAtJoin = ownProfileId();
      joinFailed = false;
      socket.emit('join:festival', festivalId, { _v: 1, presenceDelta: true }, (res?: { ok?: boolean }) => {
        joinFailed = !res?.ok;
        // The crew opened or the profile appeared while this join was in flight.
        retryJoin(openCrewId(), crewAtJoin);
        retryJoin(ownProfileId(), profileAtJoin);
      });
    };
    const retryJoin = (id: string | undefined, previousId: string | undefined) => {
      if (!joinFailed || !id || id === previousId) return;
      if (socket.connected) emitJoinFestival();
      else if (!socket.active) socket.connect();
    };
    const unsubscribeCrew = useCrewStore.subscribe((state, prev) => retryJoin(state.activeCrew?.id, prev.activeCrew?.id));
    const unsubscribeProfile = useFestivalDataStore.subscribe((state, prev) =>
      retryJoin(state.currentProfile?.id, prev.currentProfile?.id),
    );

    // Events sent while the socket was down are lost (the server keeps no
    // buffer), so a reconnect re-reads picks and crews. The full festival reload
    // is the heaviest call and lineup edits are rare: only after a long gap.
    // A hidden browser tab defers that re-read to its next return to visible (the socket stays
    // connected, so live events still apply). Native has no `document` and re-reads at once.
    let connectedBefore = socket.connected;
    let disconnectedAt: number | null = null;
    let pendingResync = false;
    let pendingFestivalReload = false;
    if (Date.now() < backfillDueRef.current) backfill();
    const handleConnect = () => {
      setConnected(true);
      emitJoinFestival();
      reconnectingRef.current = false;
      if (connectedBefore) {
        backfillDueRef.current = 0;
        const longGap = disconnectedAt !== null && Date.now() - disconnectedAt >= RECONNECT_FESTIVAL_RELOAD_GAP_MS;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          pendingResync = true;
          pendingFestivalReload ||= longGap;
        } else {
          reloadProfiles();
          reloadCrews();
          if (longGap || pendingFestivalReload) reloadFestival();
          pendingResync = pendingFestivalReload = false;
        }
      }
      connectedBefore = true;
      disconnectedAt = null;
    };

    const handleDisconnect = () => {
      setConnected(false);
      // Not active means the socket was ended, not lost: socket.io will not retry it.
      if (joinFestival && !socket.active) joinFailed = true;
      reconnectingRef.current = connectedBefore;
      disconnectedAt ??= Date.now();
    };

    const handleVisible = () => {
      if (document.visibilityState !== 'visible' || !pendingResync || !socket.connected) return;
      reloadProfiles();
      reloadCrews();
      if (pendingFestivalReload) reloadFestival();
      pendingResync = pendingFestivalReload = false;
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', handleVisible);

    socket.on('profile:created', handleProfileCreated);
    socket.on('profile:updated', handleProfileUpdated);
    socket.on('profile:identity', handleProfileIdentity);
    socket.on('profile:deleted', handleProfileDeleted);
    socket.on('crew:updated', handleCrewUpdated);
    socket.on('crew:member-joined', handleCrewMemberAdded);
    socket.on('crew:member-left', handleCrewMemberRemoved);
    socket.on('crew:status-updated', handleCrewStatusUpdated);
    socket.on('festival:created', handleFestivalCreated);
    socket.on('festival:updated', handleFestivalUpdated);
    socket.on('presence:update', handlePresenceUpdate);
    socket.on('presence:delta', handlePresenceDelta);
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    // The socket may already be connected, in which case 'connect' will not fire again.
    if (socket.connected) emitJoinFestival();

    return () => {
      unsubscribeCrew();
      unsubscribeProfile();
      socket.off('profile:created', handleProfileCreated);
      socket.off('profile:updated', handleProfileUpdated);
      socket.off('profile:identity', handleProfileIdentity);
      socket.off('profile:deleted', handleProfileDeleted);
      socket.off('crew:updated', handleCrewUpdated);
      socket.off('crew:member-joined', handleCrewMemberAdded);
      socket.off('crew:member-left', handleCrewMemberRemoved);
      socket.off('crew:status-updated', handleCrewStatusUpdated);
      socket.off('festival:created', handleFestivalCreated);
      socket.off('festival:updated', handleFestivalUpdated);
      socket.off('presence:update', handlePresenceUpdate);
      socket.off('presence:delta', handlePresenceDelta);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', handleVisible);
      // Cancel pending debounced reloads so none fire after teardown.
      cancelAll();
    };
  }, [socket, joinFestival, reloaders, backfill]);

  return { backfill };
}
