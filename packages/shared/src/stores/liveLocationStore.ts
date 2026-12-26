// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * liveLocationStore — ephemeral Live Location + SOS state for the active crew.
 *
 * PRIVACY-CRITICAL: this store is created WITHOUT the persist middleware (unlike
 * crewStore). GPS coordinates and SOS positions are NEVER written to disk
 * (AsyncStorage / localStorage). They live only in memory for the lifetime of
 * the page/app session and reset to empty on every launch — so the "share my
 * location" toggle is always OFF by default and coordinates never leak to
 * storage, analytics, or replay.
 *
 * Scope: one crew at a time. `crewId` is the crew this store is currently scoped
 * to (viewing and/or sharing). Switching crews resets peers + SOS so one crew's
 * markers never bleed into another's.
 *
 * Self-healing: `sweepStale` drops peers whose serverAt is older than the TTL
 * (defense in depth alongside the server's 120s Redis TTL + peer-stopped
 * broadcasts), so a force-quit peer's marker fades even with no clean stop event.
 *
 * Two notions of "sharing": `shareIntent` is what the USER asked for (crew, end
 * time, paused, battery opt-in) and outlives any screen; `sharingCrewId` /
 * `startSharing` / `stopSharing` only track what the publisher is sending right now.
 *
 * A `background` intent is published by the mobile native task over HTTP, not by
 * the socket publisher.
 */

import { create, StateCreator } from 'zustand';
import type { PeerLocation, SosEntry, SosViewer } from '../types';
import type { LocationPeerStoppedReason } from '../types/socket-events';
import { LIVE_LOCATION } from '../constants/config';
import { api } from '../services/api';
import { isApiClientError } from '../services/errors';

export type LiveShareEndReason = 'expired' | 'background' | 'low-power' | 'error' | 'denied' | 'rejected' | 'disabled' | 'user';

interface LiveShareIntent {
  crewId: string;
  /** ISO time the session ends. It keeps running while paused. */
  expiresAt: string;
  paused: boolean;
  shareBattery: boolean;
  /** True when the mobile native task publishes this share, not the socket publisher. */
  background: boolean;
}

interface LiveLocationState {
  /** The crew this store is scoped to (viewing/sharing), or null when inactive. */
  crewId: string | null;
  /** The crew we are actively publishing our own position to, or null. */
  sharingCrewId: string | null;
  /** The user's live-share session, or null. Cleared on a crew switch and on logout. */
  shareIntent: LiveShareIntent | null;
  /** Why the last session ended, for a one-time notice. Null while sharing or after clearShareEnded. */
  shareEndedReason: LiveShareEndReason | null;
  /** Publisher bookkeeping: epoch ms of our last published fix. */
  lastSentAt: number | null;
  /** Publisher bookkeeping: our last published coordinate (for move-threshold). */
  lastSentCoord: { lat: number; lng: number } | null;
  /** Peers currently sharing to this crew, keyed by userId. */
  peers: Record<string, PeerLocation>;
  /**
   * When each peer who was swept or lost the connection last reached the server (ISO serverAt),
   * keyed by userId, for "Lost contact 12 min ago". Only the time is kept, never the position.
   * A new fix or a deliberate stop clears the entry.
   */
  lostContact: Record<string, string>;
  /**
   * All active SOS entries for this crew, keyed by the raiser's userId. Multiple
   * crew members can have an SOS up at once; each is its own keyed slot.
   */
  sosByUser: Record<string, SosEntry>;
  /** All active SOS entries as an array, newest first (derived from `sosByUser`). */
  activeSosList: SosEntry[];
  /**
   * Raisers whose SOS was on screen but not in the last list from the server: it ended while the live
   * event could not reach us. A new array each time. Leaves out an SOS that this device is clearing.
   */
  sosMissing: string[];
}

interface LiveLocationActions {
  /**
   * Scope the store to a crew (viewing). Resets peers + SOS + sharing bookkeeping
   * when the crew changes so stale markers from another crew never render.
   */
  setActiveCrew: (crewId: string | null) => void;
  /** Mark that we have started publishing our own position to `crewId`. */
  startSharing: (crewId: string) => void;
  /** Stop publishing our own position; clears publisher bookkeeping. */
  stopSharing: () => void;
  /** Start a time-boxed share session. Clears any earlier end reason. */
  beginShare: (crewId: string, expiresAt: string, shareBattery: boolean, background?: boolean) => void;
  /** Pause hides our dot from the crew; the end time keeps running. No-op without a session. */
  setSharePaused: (paused: boolean) => void;
  /** End the session and record why. No-op without a session. */
  endShare: (reason: LiveShareEndReason) => void;
  clearShareEnded: () => void;
  /** Merge viewers into one raiser's SOS (union by userId). Ignores an unknown raiser. */
  applySosSeen: (raiserId: string, seenBy: SosViewer[]) => void;
  /** Late fix for an SOS already shown; ignored when that SOS is gone (cleared). */
  applySosLocation: (raiserId: string, position: NonNullable<SosEntry['position']>) => void;
  /** Record a just-published fix (used by the throttle in useLiveLocationPublisher). */
  recordSent: (coord: { lat: number; lng: number }, at: number) => void;
  /** Apply a peer's position. Ignored if it targets a different crew than active. */
  applyPeerUpdate: (peer: PeerLocation) => void;
  /** Remove a peer. `lost` keeps the time of their last position in `lostContact`; every other reason keeps nothing. */
  removePeer: (userId: string, reason?: LocationPeerStoppedReason) => void;
  /** Drop peers whose share is over, or whose serverAt is older than ttlMs (defense in depth vs server TTL). */
  sweepStale: (now: number, ttlMs?: number) => void;
  /** Apply an SOS (keyed by raiser userId). Ignored if it targets a different crew than active. */
  applySos: (entry: SosEntry) => void;
  /**
   * Clear SOS state. With a `raiserId`, removes just that raiser's SOS; with no
   * argument (the socket "clear-all" / resolved path) clears every active SOS.
   */
  clearSos: (raiserId?: string) => void;
  /**
   * Read the crew's active SOS list over HTTP, so a member who opens the app
   * after an SOS was raised still sees it. Never throws; keeps state on error.
   * A 503 (the server cannot read its list for a moment) is asked once more later.
   */
  loadActiveSos: (crewId: string, isRetry?: boolean) => Promise<void>;
  /** Full reset (e.g. on logout). */
  reset: () => void;
}

type LiveLocationStore = LiveLocationState & LiveLocationActions;

const EMPTY: LiveLocationState = {
  crewId: null,
  sharingCrewId: null,
  shareIntent: null,
  shareEndedReason: null,
  lastSentAt: null,
  lastSentCoord: null,
  peers: {},
  lostContact: {},
  sosByUser: {},
  activeSosList: [],
  sosMissing: [],
};

/**
 * Recompute `activeSosList` (newest first) from the keyed `sosByUser` map.
 * Centralized so every mutation that touches `sosByUser` keeps the list in sync.
 */
function deriveSos(sosByUser: Record<string, SosEntry>): Pick<LiveLocationState, 'sosByUser' | 'activeSosList'> {
  const activeSosList = Object.values(sosByUser).sort(
    (a, b) => new Date(b.raisedAt).getTime() - new Date(a.raisedAt).getTime(),
  );
  return { sosByUser, activeSosList };
}

/** `crewId:raiserId` of each clear this device has sent and not yet heard back about. */
export const sosClearsInFlight = new Set<string>();

// Numbers each SOS that left the screen, so a list requested before that cannot bring it back.
let sosEndCount = 0;
const sosEnds = new Map<string, number>();
const sosKey = (e: SosEntry) => `${e.crewId}:${e.userId}:${e.raisedAt}`;
const markSosEnded = (e: SosEntry) => sosEnds.set(sosKey(e), ++sosEndCount);

/** Longer than the server's 5 s wait between tries to reconnect to its cache. */
const SOS_RETRY_MS = 6_000;
let sosRetryTimer: ReturnType<typeof setTimeout> | undefined;

/** Several screens load the list at once; they share one retry. */
function scheduleSosRetry(retry: () => void) {
  clearTimeout(sosRetryTimer);
  sosRetryTimer = setTimeout(retry, SOS_RETRY_MS);
}

const liveLocationStore: StateCreator<LiveLocationStore> = (set, get) => ({
  ...EMPTY,

  setActiveCrew: (crewId) => {
    if (get().crewId === crewId) return;
    // Crew switch: wipe everything scoped to the previous crew, including any
    // active sharing (you must re-opt-in for the new crew — no silent re-share).
    set({ ...EMPTY, crewId });
  },

  startSharing: (crewId) => {
    set({ crewId, sharingCrewId: crewId, lastSentAt: null, lastSentCoord: null });
  },

  stopSharing: () => {
    set({ sharingCrewId: null, lastSentAt: null, lastSentCoord: null });
  },

  beginShare: (crewId, expiresAt, shareBattery, background = false) => {
    set({ shareIntent: { crewId, expiresAt, paused: false, shareBattery, background }, shareEndedReason: null });
  },

  setSharePaused: (paused) => {
    set((state) => (state.shareIntent ? { shareIntent: { ...state.shareIntent, paused } } : state));
  },

  endShare: (reason) => {
    set((state) => (state.shareIntent ? { shareIntent: null, shareEndedReason: reason } : state));
  },

  clearShareEnded: () => {
    set({ shareEndedReason: null });
  },

  applySosSeen: (raiserId, seenBy) => {
    set((state) => {
      const entry = state.sosByUser[raiserId];
      if (!entry) return state;
      const merged = new Map((entry.seenBy ?? []).map((v) => [v.userId, v]));
      for (const v of seenBy) merged.set(v.userId, v);
      return deriveSos({ ...state.sosByUser, [raiserId]: { ...entry, seenBy: [...merged.values()] } });
    });
  },

  applySosLocation: (raiserId, position) => {
    set((state) => {
      const entry = state.sosByUser[raiserId];
      if (!entry) return state;
      return deriveSos({ ...state.sosByUser, [raiserId]: { ...entry, position } });
    });
  },

  recordSent: (coord, at) => {
    set({ lastSentCoord: coord, lastSentAt: at });
  },

  applyPeerUpdate: (peer) => {
    const { crewId } = get();
    // Guard: only accept peers for the crew we're scoped to. The realtime hook
    // already guards via the router; this is defense in depth.
    if (crewId && peer.crewId !== crewId) return;
    set((state) => {
      const { [peer.userId]: _found, ...lostContact } = state.lostContact;
      return { peers: { ...state.peers, [peer.userId]: peer }, lostContact };
    });
  },

  removePeer: (userId, reason) => {
    set((state) => {
      const peer = state.peers[userId];
      if (reason === 'lost' && !peer) return state;
      if (!(userId in state.peers) && !(userId in state.lostContact)) return state;
      const next = { ...state.peers };
      delete next[userId];
      const { [userId]: _stopped, ...lostContact } = state.lostContact;
      return { peers: next, lostContact: reason === 'lost' && peer ? { ...lostContact, [userId]: peer.serverAt } : lostContact };
    });
  },

  sweepStale: (now, ttlMs = LIVE_LOCATION.STALE_MS) => {
    set((state) => {
      let changed = false;
      const next: Record<string, PeerLocation> = {};
      const lostContact = { ...state.lostContact };
      for (const [userId, peer] of Object.entries(state.peers)) {
        if (peer.expiresAt && Date.parse(peer.expiresAt) <= now) {
          changed = true;
          continue;
        }
        const serverMs = new Date(peer.serverAt).getTime();
        if (Number.isFinite(serverMs) && now - serverMs > ttlMs) {
          changed = true;
          lostContact[userId] = peer.serverAt;
          continue;
        }
        next[userId] = peer;
      }
      return changed ? { peers: next, lostContact } : state;
    });
  },

  applySos: (entry) => {
    const { crewId } = get();
    if (crewId && entry.crewId !== crewId) return;
    set((state) => deriveSos({ ...state.sosByUser, [entry.userId]: entry }));
  },

  clearSos: (raiserId) => {
    set((state) => {
      // No raiserId → the socket "clear-all" / resolved path: drop every SOS.
      if (raiserId === undefined) {
        if (Object.keys(state.sosByUser).length === 0) return state;
        state.activeSosList.forEach(markSosEnded);
        return deriveSos({});
      }
      const entry = state.sosByUser[raiserId];
      if (!entry) return state;
      markSosEnded(entry);
      const next = { ...state.sosByUser };
      delete next[raiserId];
      return deriveSos(next);
    });
  },

  loadActiveSos: async (crewId, isRetry = false) => {
    clearTimeout(sosRetryTimer);
    const before = get().sosByUser;
    const endsBefore = sosEndCount;
    try {
      const res = await api.get<{ sos: SosEntry[] }>(`/crews/${crewId}/sos`);
      if (get().crewId !== crewId) return;
      const next: Record<string, SosEntry> = {};
      for (const entry of res.sos) {
        if (entry.crewId === crewId && (sosEnds.get(sosKey(entry)) ?? 0) <= endsBefore) next[entry.userId] = entry;
      }
      const shown = Object.values(get().sosByUser);
      // A live sos:raised that landed mid-request is newer than the response. The phone clock can be wrong, so compare entries, not times.
      for (const entry of shown) {
        if (before[entry.userId]?.raisedAt !== entry.raisedAt) next[entry.userId] = entry;
      }
      const missing = shown.filter((entry) => !(entry.userId in next));
      missing.forEach(markSosEnded);
      const sosMissing = missing.map((entry) => entry.userId).filter((id) => !sosClearsInFlight.has(`${crewId}:${id}`));
      set({ ...deriveSos(next), ...(sosMissing.length > 0 && { sosMissing }) });
    } catch (err) {
      console.warn('[liveLocationStore] loadActiveSos failed; keeping current SOS state', err);
      if (isRetry || !isApiClientError(err) || err.status !== 503) return;
      scheduleSosRetry(() => {
        if (get().crewId === crewId) void get().loadActiveSos(crewId, true);
      });
    }
  },

  reset: () => {
    set({ ...EMPTY });
  },
});

// NOTE: plain create() — NO persist middleware. Ephemerality is a hard privacy
// requirement (see file header). Do not wrap this in persist().
export const useLiveLocationStore = create<LiveLocationStore>()(liveLocationStore);
