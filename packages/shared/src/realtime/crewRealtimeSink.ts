// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * CrewRealtimeSink — the injected effect boundary for crew realtime.
 *
 * The router (crewEventRouter) is pure and decides *what* should happen; the
 * sink decides *where* it lands. Mobile applies changes to the crewStore;
 * web reads crew sub-data from TanStack Query — so the shared layer must not
 * assume a single destination. `useCrewRealtime` calls the sink methods with
 * the already-resolved, already-guarded intent args.
 *
 * `createStoreSink` is the zustand-crewStore adapter (so mobile can adopt this
 * shared path later without behavior change).
 */

import type { CrewMemberDay, CrewMeetingPoint, PeerLocation, SosEntry } from '../types/domain';
import type { LocationPeerStoppedReason } from '../types/socket-events';
import { useUIStore } from '../stores/uiStore';
import { holdsAll, settledHere, unlessHeld } from '../utils/inFlightRows';

/**
 * The minimal crewStore surface the store-sink adapter depends on. Declared
 * structurally (not imported from crewStore) so the realtime module stays
 * decoupled and the adapter accepts any compatible store api (incl. test doubles).
 */
interface CrewStoreSinkApi {
  getState: () => {
    activeCrew: { id: string } | null;
    polls?: readonly { id: string }[];
    expenses?: readonly { id: string }[];
    applyHomeBaseUpdate: (crewId: string, payload: { location: string | null; time: string | null; planB?: string | null }) => void;
    applyMeetingPointUpsert: (meetingPoint: CrewMeetingPoint) => void;
    applyMeetingPointRemoval: (mpId: string) => void;
    applyCrewDays: (payload: { crewId: string; userId: string; days: CrewMemberDay[] }) => void;
    applyPollVote: (pollId: string, userId: string, optionIndexes: number[]) => void;
    applyPollClosed: (pollId: string) => void;
    loadMeetingPoints: (crewId: string) => Promise<void>;
    loadStatuses: (crewId: string) => Promise<void>;
    loadPolls: (crewId: string) => Promise<void>;
    loadExpenses: (crewId: string) => Promise<void>;
    loadPacking: (crewId: string) => Promise<void>;
    loadRides: (crewId: string) => Promise<void>;
    loadActivity: (crewId: string) => Promise<void>;
  };
}

/**
 * The minimal liveLocationStore surface the store-sink adapter depends on for
 * Live Location + SOS. Declared structurally so it stays decoupled and accepts
 * test doubles. Optional in createStoreSink — when absent, the location/SOS sink
 * methods are no-ops (a consumer that doesn't render live location).
 */
interface LiveLocationStoreSinkApi {
  getState: () => {
    applyPeerUpdate: (peer: PeerLocation) => void;
    removePeer: (userId: string, reason?: LocationPeerStoppedReason) => void;
    applySos: (entry: SosEntry) => void;
    clearSos: (raiserId?: string) => void;
    loadActiveSos: (crewId: string) => Promise<void>;
  };
}

export interface CrewRealtimeSink {
  onHomeBaseUpdated: (crewId: string, payload: { location: string | null; time: string | null; planB?: string | null }) => void;
  onMeetingPointUpsert: (crewId: string, meetingPoint: CrewMeetingPoint) => void;
  onMeetingPointRemoved: (crewId: string, mpId: string) => void;
  onDaysUpdated: (crewId: string, payload: { crewId: string; userId: string; days: CrewMemberDay[] }) => void;
  /**
   * Poll-created carries no full poll shape; the authoritative reload happens
   * in the hook's debounced path. `partial` carries the raw event fields for
   * sinks that want an optimistic insert. `pollIds` lists every poll the debounced
   * window covers; it is absent when the sink cannot vouch for the whole window.
   */
  onPollCreated: (
    crewId: string,
    partial: {
      pollId: string;
      question: string;
      options: string[];
      createdBy: string;
    },
    pollIds?: string[],
  ) => void;
  onPollVoted: (crewId: string, pollId: string, userId: string, optionIndexes: number[]) => void;
  onPollClosed: (crewId: string, pollId: string) => void;
  /** `addedIds` is set only when every event in the debounced window was a `crew:expense-added` with an id. */
  onExpensesChanged: (crewId: string, addedIds?: string[]) => void;
  onPackingChanged: (crewId: string) => void;
  onRidesChanged: (crewId: string) => void;
  onActivityLogged: (crewId: string) => void;
  // ── Live Location + SOS (full payloads; applied immediately, no debounce) ──
  onLocationPeerUpdate: (crewId: string, peer: PeerLocation) => void;
  onLocationPeerStopped: (crewId: string, userId: string, reason: LocationPeerStoppedReason) => void;
  onSosRaised: (crewId: string, sos: SosEntry) => void;
  onSosCleared: (crewId: string, userId: string, clearedBy: string) => void;
  /** Re-read the active SOS list (socket (re)connect). Optional so older sink doubles still compile. */
  onSosResync?: (crewId: string) => void;
  /**
   * Re-read the crew sub-resources after a socket reconnect (events sent during
   * the drop are lost), and after a refused offline write. Sinks skip it while offline
   * writes are still queued, so a mid-drain reload cannot drop optimistic rows;
   * useCrewRealtime calls again once the queue is empty. Optional for older doubles.
   */
  onReconnectResync?: (crewId: string) => void;
}

/**
 * Adapter mapping the sink to the existing crewStore socket-driven setters.
 *
 * Semantics mirror mobile's useRealtimeSync:
 * - home base / meeting points / poll-vote / poll-closed apply in place
 * - poll-created reloads the authoritative poll list (payload lacks the full
 *   poll: created_at / closed / votes), guarded against a stale active crew
 * - expenses / activity reload their authoritative lists
 * - the echo of this client's own poll or expense create reloads nothing (unlessHeld)
 *
 * Reload methods re-read the *current* active crew id before firing so a crew
 * switch between event and (debounced) flush can't write the wrong crew's data.
 */
export function createStoreSink(
  crewStoreApi: CrewStoreSinkApi,
  liveLocationApi?: LiveLocationStoreSinkApi,
  // A consumer whose feed reads on open passes this, so a closed feed costs no request.
  activityFeedOpen: () => boolean = () => true,
): CrewRealtimeSink {
  const stillActive = (crewId: string): boolean => crewStoreApi.getState().activeCrew?.id === crewId;

  return {
    onHomeBaseUpdated: (crewId, payload) => {
      crewStoreApi.getState().applyHomeBaseUpdate(crewId, payload);
    },
    onMeetingPointUpsert: (_crewId, meetingPoint) => {
      crewStoreApi.getState().applyMeetingPointUpsert(meetingPoint);
    },
    onMeetingPointRemoved: (_crewId, mpId) => {
      crewStoreApi.getState().applyMeetingPointRemoval(mpId);
    },
    onDaysUpdated: (_crewId, payload) => {
      crewStoreApi.getState().applyCrewDays(payload);
    },
    // The event lacks the full poll shape, so a poll the store does not hold reloads the authoritative list.
    onPollCreated: (crewId, _partial, pollIds) =>
      unlessHeld(
        'polls',
        crewId,
        () => crewStoreApi.getState().polls,
        (rows) => holdsAll(rows, pollIds),
        () => undefined,
        () => {
          if (!stillActive(crewId)) return;
          void crewStoreApi
            .getState()
            .loadPolls(crewId)
            .catch(() => {});
        },
      ),
    onPollVoted: (_crewId, pollId, userId, optionIndexes) => {
      crewStoreApi.getState().applyPollVote(pollId, userId, optionIndexes);
    },
    onPollClosed: (_crewId, pollId) => {
      crewStoreApi.getState().applyPollClosed(pollId);
    },
    // addExpense reads the balances itself, but only for a row it settled: an offline replay still reloads.
    onExpensesChanged: (crewId, addedIds) =>
      unlessHeld(
        'expenses',
        crewId,
        () => crewStoreApi.getState().expenses,
        (rows) => holdsAll(rows, addedIds) && !!addedIds?.every(settledHere),
        () => undefined,
        () => {
          if (!stillActive(crewId)) return;
          void crewStoreApi
            .getState()
            .loadExpenses(crewId)
            .catch(() => {});
        },
      ),
    onPackingChanged: (crewId) => {
      if (!stillActive(crewId)) return;
      void crewStoreApi
        .getState()
        .loadPacking(crewId)
        .catch(() => {});
    },
    onRidesChanged: (crewId) => {
      if (!stillActive(crewId)) return;
      void crewStoreApi
        .getState()
        .loadRides(crewId)
        .catch(() => {});
    },
    onActivityLogged: (crewId) => {
      if (!stillActive(crewId) || !activityFeedOpen()) return;
      void crewStoreApi
        .getState()
        .loadActivity(crewId)
        .catch(() => {});
    },
    // ── Live Location + SOS → liveLocationStore (no-op if not wired) ─────────
    onLocationPeerUpdate: (_crewId, peer) => {
      liveLocationApi?.getState().applyPeerUpdate(peer);
    },
    onLocationPeerStopped: (_crewId, userId, reason) => {
      liveLocationApi?.getState().removePeer(userId, reason);
    },
    onSosRaised: (_crewId, sos) => {
      liveLocationApi?.getState().applySos(sos);
    },
    onSosCleared: (_crewId, userId) => {
      // Clear only the raiser this event names. clearSos() with no argument is
      // the store's documented drop-every-SOS path, so forwarding nothing here
      // wiped every other crew member's still-active SOS.
      liveLocationApi?.getState().clearSos(userId);
    },
    onSosResync: (crewId) => {
      void liveLocationApi?.getState().loadActiveSos(crewId);
    },
    onReconnectResync: (crewId) => {
      if (!stillActive(crewId) || useUIStore.getState().pendingSync > 0) return;
      const s = crewStoreApi.getState();
      // Crew days are not listed: the same reconnect re-selects the crew (useRealtimeStoreSync), and selectCrew reads them.
      for (const load of [
        s.loadMeetingPoints,
        s.loadPolls,
        s.loadExpenses,
        s.loadPacking,
        s.loadRides,
        ...(activityFeedOpen() ? [s.loadActivity] : []),
        s.loadStatuses,
      ]) {
        void load(crewId).catch((e: unknown) => console.warn('crew resync failed', e));
      }
    },
  };
}
