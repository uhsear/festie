// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * useCrewRealtime — platform-agnostic wiring for crew sub-feature realtime.
 *
 * Registers all `crew:*` sub-feature socket listeners, runs each payload through
 * the pure router (crewEventRouter), and dispatches the resulting intent to an
 * injected `CrewRealtimeSink`. It owns the 300ms trailing debouncer (keyed) for
 * the reload-style intents and, when `joinRoom` is set, emits `join:crew` /
 * `leave:crew` keyed on the active crew id (mirrors mobile's room lifecycle), then
 * pulls the positions of members who already share (`location:sync`).
 *
 * It does NOT own the socket connection — the caller supplies a connected (or
 * connecting) socket. Mobile keeps connecting via useRealtimeSync; web supplies
 * its own socket. This separation lets web use a TanStack-Query-backed sink and
 * mobile use the crewStore sink without duplicating the routing/guard logic.
 */

import { useEffect, useRef } from 'react';
import type { Socket } from '../services/socket';
import { sendUnsentStops } from '../services/liveStop';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { useModerationStore } from '../stores/moderationStore';
import { useUIStore } from '../stores/uiStore';
import {
  routeHomeBaseUpdated,
  routeMeetingPointUpsert,
  routeMeetingPointRemoved,
  routePollCreated,
  routePollVoted,
  routePollClosed,
  routeCrewScoped,
  routeLocationPeerUpdate,
  routeLocationPeerStopped,
  routeSosRaised,
  routeSosCleared,
} from '../realtime/crewEventRouter';
import type { CrewRealtimeSink } from '../realtime/crewRealtimeSink';
import { SOS_ENDED_NOTICE, sosResolvedNoticeText } from '../utils/crewNotices';
import type {
  CrewHomeBaseUpdatedPayload,
  CrewMeetingPointPayload,
  CrewMeetingPointRemovedPayload,
  CrewDaysUpdatedPayload,
  CrewPollCreatedPayload,
  CrewPollVotedPayload,
  CrewPollClosedPayload,
  CrewExpensePayload,
  CrewExpenseDeletedPayload,
  CrewExpenseUpdatedPayload,
  CrewPackingChangedPayload,
  CrewRidesChangedPayload,
  CrewActivityPayload,
  LocationPeerUpdatePayload,
  LocationPeerStoppedPayload,
  SosRaisedPayload,
  SosClearedPayload,
  SosSeenPayload,
  SosLocationPayload,
  CrewPhotoAlbumUpdatedPayload,
} from '../types/socket-events';

interface UseCrewRealtimeOptions {
  /** A socket from the caller. The hook registers/cleans up listeners on it. */
  socket: Socket | null;
  /**
   * Resolves the currently-active crew id (or null). Read live on every event
   * so guards reflect the latest crew even between renders. Should be stable.
   */
  getActiveCrewId: () => string | null;
  /** Where routed intents land (crewStore adapter, Query invalidation, etc.). */
  sink: CrewRealtimeSink;
  /**
   * When true (default), emit join:crew on connect / active-crew change and
   * leave:crew on cleanup / change. Set false if the caller manages rooms.
   */
  joinRoom?: boolean;
  /**
   * Shows a lasting notice when someone else ended my SOS, or when it ended while I was away (then with its own title).
   * `null` takes it away: my new SOS is showing.
   */
  onSosNotice?: (message: string | null, title?: string) => void;
}

const DEBOUNCE_MS = 300;

export function useCrewRealtime({ socket, getActiveCrewId, sink, joinRoom = true, onSosNotice }: UseCrewRealtimeOptions): void {
  // Held in a ref so an inline callback from the caller does not re-register listeners on every render.
  const onSosNoticeRef = useRef(onSosNotice);
  onSosNoticeRef.current = onSosNotice;

  // sos:cleared is not sent again to a raiser who was offline or in the background, so the next list tells.
  // Any screen can load that list, with or without a socket. A new SOS can come from it too, when its event was missed.
  useEffect(
    () =>
      useLiveLocationStore.subscribe((now, prev) => {
        const me = useAuthStore.getState().user?.id;
        if (!me) return;
        if (now.sosByUser[me] && !prev.sosByUser[me]) onSosNoticeRef.current?.(null);
        if (now.sosMissing !== prev.sosMissing && now.sosMissing.includes(me)) {
          onSosNoticeRef.current?.(SOS_ENDED_NOTICE.message, SOS_ENDED_NOTICE.title);
        }
      }),
    [],
  );

  // A sink skips the reconnect re-read while offline changes wait, and a refused change leaves what the person did in
  // the lists. Both owe the lists one read: once the queue is empty and there is signal, trailing by the debounce.
  const listsOwed = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const readLists = () => {
      const { pendingSync, offlineMode } = useUIStore.getState();
      if (pendingSync > 0 || offlineMode) return;
      listsOwed.current = false;
      const id = getActiveCrewId();
      if (id) sink.onReconnectResync?.(id);
    };
    const unsubscribe = useUIStore.subscribe((now, prev) => {
      if (now.failedSync.length > prev.failedSync.length) listsOwed.current = true;
      if (!listsOwed.current || now.pendingSync > 0 || now.offlineMode) return;
      clearTimeout(timer);
      timer = setTimeout(readLists, DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [getActiveCrewId, sink]);

  // Re-run when the socket identity or the active crew id changes so we leave
  // the old crew room and join the new one. getActiveCrewId is read both for
  // the dependency snapshot and live inside handlers.
  // Subscribe to the open crew so a crew change re-renders this hook. The getter
  // alone is a snapshot, so the room join waited for an unrelated render.
  useCrewStore((s) => s.activeCrew?.id);
  const activeCrewId = getActiveCrewId();

  useEffect(() => {
    if (!socket) return;
    let disposed = false;

    // ── Keyed trailing debouncer (300ms) ───────────────────────────────────
    const timers: Record<string, ReturnType<typeof setTimeout>> = {};
    const schedule = (key: string, fn: () => void) => {
      if (timers[key]) clearTimeout(timers[key]);
      timers[key] = setTimeout(() => {
        delete timers[key];
        fn();
      }, DEBOUNCE_MS);
    };

    // Ids that each debounced reload covers, so a sink can skip a reload that only repeats rows it holds.
    // `null` once any event in the window carries no id: the sink then reloads as before.
    const windowIds: Record<string, string[] | null> = {};
    const collectId = (key: string, id: string | undefined) => {
      const ids = key in windowIds ? windowIds[key] : [];
      windowIds[key] = id && ids ? [...ids, id] : null;
    };
    const takeIds = (key: string) => {
      const ids = windowIds[key];
      delete windowIds[key];
      return ids ?? undefined;
    };

    // ── Handlers: route -> (debounce for reloads) -> sink ───────────────────
    const handleHomeBaseUpdated = (data: CrewHomeBaseUpdatedPayload) => {
      const intent = routeHomeBaseUpdated(data, getActiveCrewId());
      if (intent) {
        sink.onHomeBaseUpdated(intent.crewId, {
          location: intent.location,
          time: intent.time,
          ...('planB' in intent ? { planB: intent.planB } : {}),
        });
      }
    };

    const handleMeetingPointUpsert = (data: CrewMeetingPointPayload) => {
      const intent = routeMeetingPointUpsert(data, getActiveCrewId());
      if (intent) sink.onMeetingPointUpsert(intent.crewId, intent.meetingPoint);
    };

    const handleMeetingPointRemoved = (data: CrewMeetingPointRemovedPayload) => {
      const intent = routeMeetingPointRemoved(data, getActiveCrewId());
      if (intent) sink.onMeetingPointRemoved(intent.crewId, intent.mpId);
    };

    const handleDaysUpdated = (data: CrewDaysUpdatedPayload) => {
      if (data.crewId !== getActiveCrewId()) return;
      sink.onDaysUpdated(data.crewId, data);
    };

    const handlePollCreated = (data: CrewPollCreatedPayload) => {
      if (useModerationStore.getState().isBlocked(data?.createdBy)) return;
      const intent = routePollCreated(data, getActiveCrewId());
      if (!intent) return;
      // Reload-style: the payload lacks the full poll shape. Debounce so a burst
      // coalesces, keyed by crew so distinct crews don't clobber each other.
      const key = `crew-polls:${intent.crewId}`;
      collectId(key, intent.pollId);
      schedule(key, () => {
        sink.onPollCreated(
          intent.crewId,
          {
            pollId: intent.pollId,
            question: intent.question,
            options: intent.options,
            createdBy: intent.createdBy,
          },
          takeIds(key),
        );
      });
    };

    const handlePollVoted = (data: CrewPollVotedPayload) => {
      const intent = routePollVoted(data, getActiveCrewId());
      if (intent) {
        sink.onPollVoted(intent.crewId, intent.pollId, intent.userId, intent.optionIndexes);
      }
    };

    const handlePollClosed = (data: CrewPollClosedPayload) => {
      const intent = routePollClosed(data, getActiveCrewId());
      if (intent) sink.onPollClosed(intent.crewId, intent.pollId);
    };

    const handleExpensesChanged = (data: { crewId: string }, addedId?: string) => {
      const crewId = routeCrewScoped(data, getActiveCrewId());
      if (!crewId) return;
      const key = `crew-expenses:${crewId}`;
      collectId(key, addedId);
      schedule(key, () => {
        sink.onExpensesChanged(crewId, takeIds(key));
      });
    };
    // Only an add can be vouched for by id; an edit or delete changes rows the sink already holds.
    const handleExpenseAdded = (data: CrewExpensePayload) => {
      const id = data?.expense?.id;
      handleExpensesChanged(data, typeof id === 'string' ? id : undefined);
    };
    const handleExpenseEdited = (data: CrewExpenseDeletedPayload | CrewExpenseUpdatedPayload) => handleExpensesChanged(data);

    const handlePackingChanged = (data: CrewPackingChangedPayload) => {
      const crewId = routeCrewScoped(data, getActiveCrewId());
      if (!crewId) return;
      schedule(`crew-packing:${crewId}`, () => {
        sink.onPackingChanged(crewId);
      });
    };

    const handleRidesChanged = (data: CrewRidesChangedPayload) => {
      const crewId = routeCrewScoped(data, getActiveCrewId());
      if (!crewId) return;
      schedule(`crew-rides:${crewId}`, () => {
        sink.onRidesChanged(crewId);
      });
    };

    // The server frees the member's ride seat and splits their expense share again, with no ride or expense event.
    const handleMemberRemoved = (data: { crewId: string; userId: string }) => {
      handleRidesChanged(data);
      handleExpensesChanged(data);
    };

    const handleMemberReturned = (data: { crewId: string }) => handleExpensesChanged(data);

    const handleActivityLogged = (data: CrewActivityPayload) => {
      const crewId = routeCrewScoped(data, getActiveCrewId());
      if (!crewId) return;
      schedule(`crew-activity:${crewId}`, () => {
        sink.onActivityLogged(crewId);
      });
    };

    // ── Live Location + SOS handlers (applied IMMEDIATELY — full payloads, no
    // debounce; the 300ms debounce is only for reload-style intents above). ───
    const handleLocationPeerUpdate = (data: LocationPeerUpdatePayload) => {
      if (useModerationStore.getState().isBlocked(data?.userId)) return;
      const intent = routeLocationPeerUpdate(data, getActiveCrewId(), useAuthStore.getState().user?.id ?? null);
      if (intent) sink.onLocationPeerUpdate(intent.crewId, intent.peer);
    };

    // Numbers each stop, so a snapshot can tell which peers stopped after it was requested.
    let stopCount = 0;
    const lastStop = new Map<string, number>();
    const handleLocationPeerStopped = (data: LocationPeerStoppedPayload) => {
      const intent = routeLocationPeerStopped(data, getActiveCrewId());
      if (!intent) return;
      lastStop.set(intent.userId, ++stopCount);
      sink.onLocationPeerStopped(intent.crewId, intent.userId, intent.reason);
    };

    // Peers who already share send nothing until their next fix, so pull their last positions.
    // Any failure is ignored: the next live fix still arrives.
    const requestLocationSnapshot = (crewId: string) => {
      const stopsBefore = stopCount;
      socket.emit('location:sync', { _v: 1, crewId }, (res?: { peers?: LocationPeerUpdatePayload[] }) => {
        if (disposed) return;
        for (const peer of res?.peers ?? []) {
          if ((lastStop.get(peer.userId) ?? 0) > stopsBefore) continue;
          // The server broadcasts a fix before it caches it, so the snapshot can be the older one.
          const shown = useLiveLocationStore.getState().peers[peer.userId];
          if (shown && Date.parse(shown.serverAt) >= Date.parse(peer.serverAt)) continue;
          handleLocationPeerUpdate(peer);
        }
      });
    };

    const handleSosRaised = (data: SosRaisedPayload) => {
      const intent = routeSosRaised(data, getActiveCrewId());
      if (!intent) return;
      if (intent.sos.userId === useAuthStore.getState().user?.id) onSosNoticeRef.current?.(null);
      sink.onSosRaised(intent.crewId, intent.sos);
    };

    const handleSosCleared = (data: SosClearedPayload) => {
      const intent = routeSosCleared(data, getActiveCrewId());
      if (!intent) return;
      const { userId, clearedBy, clearedById } = intent;
      const endedMine = userId === useAuthStore.getState().user?.id && userId in useLiveLocationStore.getState().sosByUser;
      // Without an id (an older server) my own "I'm safe" looks the same, so say nothing.
      if (endedMine && clearedById && clearedById !== userId) onSosNoticeRef.current?.(sosResolvedNoticeText(clearedBy));
      sink.onSosCleared(intent.crewId, userId, clearedBy);
    };

    // Written straight to the store: no app sink needs to change for seen-by.
    const handleSosSeen = (data: SosSeenPayload) => {
      if (data.crewId !== getActiveCrewId()) return;
      useLiveLocationStore.getState().applySosSeen(data.raiserId, data.seenBy);
    };

    const handleSosLocation = (data: SosLocationPayload) => {
      if (data.crewId !== getActiveCrewId()) return;
      // No block check: you still see the SOS of a person you blocked, so also where it is. The store takes this only while that SOS runs.
      useLiveLocationStore.getState().applySosLocation(data.userId, data.position);
    };

    // Written straight to the store, like sos:seen: the album link lives on the crew record.
    const handlePhotoAlbumUpdated = (data: CrewPhotoAlbumUpdatedPayload) => {
      useCrewStore.getState().applyPhotoAlbumUpdate(data.crewId, { photoAlbumUrl: data.photoAlbumUrl });
    };

    // ── Register listeners ──────────────────────────────────────────────────
    socket.on('crew:home-base-updated', handleHomeBaseUpdated);
    socket.on('crew:photo-album-updated', handlePhotoAlbumUpdated);
    socket.on('crew:meeting-point-created', handleMeetingPointUpsert);
    socket.on('crew:meeting-point-updated', handleMeetingPointUpsert);
    socket.on('crew:meeting-point-removed', handleMeetingPointRemoved);
    socket.on('crew:days-updated', handleDaysUpdated);
    socket.on('crew:poll-created', handlePollCreated);
    socket.on('crew:poll-voted', handlePollVoted);
    socket.on('crew:poll-closed', handlePollClosed);
    socket.on('crew:expense-added', handleExpenseAdded);
    socket.on('crew:expense-deleted', handleExpenseEdited);
    socket.on('crew:expense-updated', handleExpenseEdited);
    socket.on('crew:packing-created', handlePackingChanged);
    socket.on('crew:packing-updated', handlePackingChanged);
    socket.on('crew:packing-deleted', handlePackingChanged);
    socket.on('crew:ride-created', handleRidesChanged);
    socket.on('crew:ride-updated', handleRidesChanged);
    socket.on('crew:ride-deleted', handleRidesChanged);
    // The open balance of someone who comes back counts again.
    socket.on('crew:member-joined', handleMemberReturned);
    socket.on('crew:member-left', handleMemberRemoved);
    socket.on('crew:member-kicked', handleMemberRemoved);
    socket.on('crew:activity', handleActivityLogged);
    socket.on('location:peer-update', handleLocationPeerUpdate);
    socket.on('location:peer-stopped', handleLocationPeerStopped);
    socket.on('sos:raised', handleSosRaised);
    socket.on('sos:cleared', handleSosCleared);
    socket.on('sos:seen', handleSosSeen);
    socket.on('sos:location', handleSosLocation);

    // ── Crew room lifecycle ─────────────────────────────────────────────────
    // Join on connect AND immediately (the socket may already be connected when
    // this effect runs, in which case 'connect' won't fire again).
    const joinId = getActiveCrewId();
    // The server answers location:sync only for a crew room this socket is in, so ask from the join ack.
    const joinCrewRoom = (crewId: string) => {
      socket.emit('join:crew', { _v: 1, crewId, profileDelta: true }, (res?: { ok?: boolean }) => {
        if (res?.ok && !disposed && getActiveCrewId() === crewId) requestLocationSnapshot(crewId);
      });
    };
    // The blocked ids must be known before the first peer event. A no-op for guests.
    // A failed load is retried on every reconnect until it succeeds, and logged, never swallowed.
    const loadBlocks = () =>
      useModerationStore.getState().load().catch((err) => console.warn('[moderation] block list load failed', err));
    if (joinId) void loadBlocks();
    // A 'connect' on a socket that was connected before is a reconnect: crew
    // events sent during the drop are lost, so the sink re-reads the lists. The
    // re-read trails by 300ms, so a flapping link reads once, after the last
    // connect. SOS stays immediate: it is the safety path.
    // A hidden browser tab defers that re-read to its next return to visible; SOS and the room
    // join stay immediate. Native has no `document` and re-reads at once.
    let connectedBefore = socket.connected;
    let resyncPending = false;
    const scheduleResync = (id: string) =>
      schedule(`crew-resync:${id}`, () => {
        if (useUIStore.getState().pendingSync > 0) listsOwed.current = true;
        sink.onReconnectResync?.(id);
      });
    const handleConnect = () => {
      sendUnsentStops();
      if (!joinRoom) return;
      const id = getActiveCrewId();
      if (id) {
        if (!useModerationStore.getState().loaded) void loadBlocks();
        joinCrewRoom(id);
        sink.onSosResync?.(id);
        if (connectedBefore) {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') resyncPending = true;
          else scheduleResync(id);
        }
      }
      connectedBefore = true;
    };
    const handleVisible = () => {
      if (document.visibilityState !== 'visible' || !resyncPending) return;
      resyncPending = false;
      const id = getActiveCrewId();
      if (id) scheduleResync(id);
    };
    socket.on('connect', handleConnect);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', handleVisible);
    if (joinRoom && joinId && socket.connected) joinCrewRoom(joinId);

    // ── Cleanup ─────────────────────────────────────────────────────────────
    return () => {
      disposed = true;
      socket.off('crew:home-base-updated', handleHomeBaseUpdated);
      socket.off('crew:photo-album-updated', handlePhotoAlbumUpdated);
      socket.off('crew:meeting-point-created', handleMeetingPointUpsert);
      socket.off('crew:meeting-point-updated', handleMeetingPointUpsert);
      socket.off('crew:meeting-point-removed', handleMeetingPointRemoved);
      socket.off('crew:days-updated', handleDaysUpdated);
      socket.off('crew:poll-created', handlePollCreated);
      socket.off('crew:poll-voted', handlePollVoted);
      socket.off('crew:poll-closed', handlePollClosed);
      socket.off('crew:expense-added', handleExpenseAdded);
      socket.off('crew:expense-deleted', handleExpenseEdited);
      socket.off('crew:expense-updated', handleExpenseEdited);
      socket.off('crew:packing-created', handlePackingChanged);
      socket.off('crew:packing-updated', handlePackingChanged);
      socket.off('crew:packing-deleted', handlePackingChanged);
      socket.off('crew:ride-created', handleRidesChanged);
      socket.off('crew:ride-updated', handleRidesChanged);
      socket.off('crew:ride-deleted', handleRidesChanged);
      socket.off('crew:member-joined', handleMemberReturned);
      socket.off('crew:member-left', handleMemberRemoved);
      socket.off('crew:member-kicked', handleMemberRemoved);
      socket.off('crew:activity', handleActivityLogged);
      socket.off('location:peer-update', handleLocationPeerUpdate);
      socket.off('location:peer-stopped', handleLocationPeerStopped);
      socket.off('sos:raised', handleSosRaised);
      socket.off('sos:cleared', handleSosCleared);
      socket.off('sos:seen', handleSosSeen);
      socket.off('sos:location', handleSosLocation);
      socket.off('connect', handleConnect);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', handleVisible);

      // Cancel pending debounced reloads.
      for (const k of Object.keys(timers)) {
        clearTimeout(timers[k]);
        delete timers[k];
      }

      // Leave the room we joined (no-op if not connected/joined).
      if (joinRoom && joinId && socket.connected) {
        socket.emit('leave:crew', { _v: 1, crewId: joinId });
      }
    };
    // activeCrewId is intentionally a dependency: it changes -> we leave the old
    // crew room (cleanup) and join the new one (effect body). getActiveCrewId /
    // sink are assumed stable by the caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, activeCrewId, joinRoom]);
}
