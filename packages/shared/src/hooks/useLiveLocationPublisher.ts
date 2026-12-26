// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * useLiveLocationPublisher — platform-agnostic live-location publisher.
 *
 * Given a connected socket, an active crewId, and an INJECTED geolocation
 * watcher (navigator.geolocation.watchPosition on web; Location.watchPositionAsync
 * on mobile), this hook:
 *   1. emits `location:share` on enable (server sets sharingCrewId),
 *   2. starts the injected watcher,
 *   3. once the server accepts the share, throttles fixes via shouldPublishLocation and emits
 *      `location:update`; each acceptance (start, reconnect) also sends the newest fix at once
 *      unless it is older than STALE_MS,
 *   4. relays `expiresAt` on every emit and starts nothing once it has passed. The
 *      caller (useLiveShareSession) owns the end timer and turns `enabled` off,
 *   5. emits `location:stop` + stops the watcher on disable / unmount / teardown. Without a line
 *      the stop is kept, and useCrewRealtime sends it on the next connect.
 *
 * The actual GPS source is injected so this stays free of platform deps. All
 * coordinate state flows through the non-persisted liveLocationStore — nothing
 * touches disk.
 */

import { useEffect } from 'react';
import type { Socket } from '../services/socket';
import { LIVE_LOCATION } from '../constants/config';
import { noteUnsentStop } from '../services/liveLocation';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { isPeerStale, shouldPublishLocation } from '../utils/liveShare';

/** The longest a dead line looks connected: the server's ping interval and timeout (25 s + 60 s), and a little more. */
const DEAD_LINE_MS = 90_000;

/** A single GPS fix as the injected watcher reports it. */
export interface GeoFix {
  lat: number;
  lng: number;
  accuracy?: number;
  /** GPS course/heading in degrees clockwise from north (peers render a travel arrow). */
  heading?: number;
  speed?: number;
  /**
   * Phase 4C: device battery % (0–100) at fix time. OPTIONAL — the web adapter
   * may read the (non-standard) Battery API; the mobile adapter reads expo-battery.
   * When absent the peer popup simply omits the battery chip.
   */
  battery?: number;
  /**
   * Peer low-power flag (#5): the device is in battery-saver / low-power mode at
   * fix time. OPTIONAL — the mobile adapter reads it from expo-battery; absent on
   * web / when unavailable, in which case the peer popup omits the low-power cue.
   */
  lowPower?: boolean;
  /** ISO timestamp at fix time. Defaults to now if the watcher omits it. */
  capturedAt?: string;
}

/**
 * The injected geolocation source. Called once on start; must invoke `onFix` for
 * every new position and return a teardown function that stops watching.
 */
export type GeoWatcher = (onFix: (fix: GeoFix) => void, onError?: (err: unknown) => void) => () => void;

interface UseLiveLocationPublisherOptions {
  /** A connected (or connecting) socket. */
  socket: Socket | null;
  /** The crew to share to, or null. */
  crewId: string | null;
  /** Master on/off — OFF by default; the UI flips this on explicit opt-in. */
  enabled: boolean;
  /** Injected platform geolocation watcher (navigator / expo-location). */
  watchPosition: GeoWatcher;
  /** Absolute ISO end time. Without one, or with one that has passed, nothing is shared. */
  expiresAt: string | null | undefined;
  /**
   * Whether to relay battery and low-power state. `false` strips both from every
   * emit (the sharer did not opt in); undefined keeps the fix as the watcher gave it.
   */
  shareBattery?: boolean;
  /** Called if the geolocation source errors (permission revoked, etc.). */
  onError?: (err: unknown) => void;
  /**
   * Called when the server rejects `location:share` (NOT_A_MEMBER,
   * NOT_IN_CREW_ROOM, TOO_MANY_SHARING_SOCKETS, FEATURE_DISABLED, ...). By the
   * time this fires the hook has already rolled back the optimistic sharing
   * state and torn down the GPS watcher; the caller only needs to update its
   * own UI. Deliberately NOT followed by a `location:stop` emit — the server
   * never granted this share, so there is nothing server-side to stop.
   */
  onShareRejected?: (code?: string) => void;
}

export function useLiveLocationPublisher({
  socket,
  crewId,
  enabled,
  watchPosition,
  expiresAt,
  shareBattery,
  onError,
  onShareRejected,
}: UseLiveLocationPublisherOptions): void {
  useEffect(() => {
    if (!enabled || !socket || !crewId || !expiresAt) return;
    // Written as "not in the future" so an unreadable date (NaN) shares nothing either.
    if (!(Date.parse(expiresAt) > Date.now())) return;

    const store = useLiveLocationStore;
    let stopped = false;
    // The server drops every update until it has accepted the share on this connection, so fixes wait for its ack.
    let granted = false;
    /** The newest fix, sent or not. It goes out on each ack while it is recent: a still device may report no other. */
    let latest: GeoFix | null = null;

    // 1. Declare intent to share.
    store.getState().startSharing(crewId);
    // Not connected yet: the server rejects the share until the socket is in the crew room, so
    // skip the first emit and let the connect handler send it from the join ack.
    if (socket.connected) socket.emit('location:share', { _v: 1, crewId, expiresAt }, handleShareAck);

    // Re-announce on reconnect: the server keeps the share grant on
    // per-connection state (socket.data.sharingCrewId), so a disconnect/
    // reconnect silently kills sharing — every location:update is rejected
    // NOT_SHARING until we re-emit the intent. The server only accepts the share
    // once the socket is in the crew room, and useCrewRealtime's own join:crew
    // races this listener, so join (idempotent) and share from its ack.
    const onReconnect = () => {
      if (stopped) return;
      socket.emit('join:crew', { _v: 1, crewId }, () => {
        if (!stopped) socket.emit('location:share', { _v: 1, crewId, expiresAt }, handleShareAck);
      });
    };
    socket.on('connect', onReconnect);
    // An update emitted while disconnected is buffered and sent before the new share, so the server drops it.
    const onDisconnect = () => {
      granted = false;
    };
    socket.on('disconnect', onDisconnect);

    const publish = (fix: GeoFix) => {
      const now = Date.now();
      socket.emit('location:update', {
        _v: 1,
        crewId,
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        heading: fix.heading,
        speed: fix.speed,
        // Phase 4C: relay battery (when a source supplies it) + the fixed
        // share-window expiry so peers can render direction/battery/countdown.
        // Pure pass-through: the adapter reads the level (mobile: expo-battery).
        battery: shareBattery === false ? undefined : fix.battery,
        // Peer low-power flag (#5): relay the sharer's battery-saver state (when
        // a source supplies it) so peers see a low-power cue next to the battery
        // chip. Optional — undefined on web / when unavailable; pure pass-through.
        lowPower: shareBattery === false ? undefined : fix.lowPower,
        expiresAt,
        capturedAt: fix.capturedAt,
      });
      store.getState().recordSent({ lat: fix.lat, lng: fix.lng }, now);
    };

    // 2. Start watching. Each fix is throttled before publishing.
    const teardownWatcher = watchPosition(
      (fix) => {
        if (stopped) return;
        const now = Date.now();
        latest = { ...fix, capturedAt: fix.capturedAt ?? new Date(now).toISOString() };
        const { lastSentCoord, lastSentAt } = store.getState();
        if (granted && shouldPublishLocation(lastSentCoord, latest, lastSentAt, now)) publish(latest);
      },
      (err) => {
        onError?.(err);
      },
    );

    // Local (non-network) teardown shared by stop() and a rejected-share ack:
    // stops the listener/watcher and rolls back the optimistic store
    // write. Split out so a rejection (never granted server-side) can clean
    // up WITHOUT stop()'s location:stop emit below — the server never granted
    // the share, so there is nothing server-side to stop. (The handler is now
    // gated on admission to the named crew, so an emit here would simply be
    // refused; skipping it keeps the pointless round-trip off the path.)
    function teardownLocal() {
      if (stopped) return;
      stopped = true;
      socket!.off('connect', onReconnect);
      socket!.off('disconnect', onDisconnect);
      try {
        teardownWatcher();
      } catch {
        /* watcher already torn down */
      }
      store.getState().stopSharing();
    }

    // Ack handler for `location:share` (both the initial emit above and the
    // reconnect re-announce): the server can reject after we've already
    // optimistically started sharing. Roll the optimistic state back and let
    // the caller know — otherwise every location:update keeps coming back
    // NOT_SHARING while the UI still claims we're sharing. Guarded on
    // `!stopped` so a late/stale ack arriving after a normal stop (unmount,
    // expiry, manual toggle-off) is a no-op.
    function handleShareAck(response: { ok: boolean; code?: string }) {
      if (stopped) return;
      if (response.ok) {
        granted = true;
        // Peers judge freshness by when the server got a fix, so an old one would look live: wait for the next.
        if (latest && !isPeerStale(latest.capturedAt, Date.now(), LIVE_LOCATION.STALE_MS)) publish(latest);
        return;
      }
      teardownLocal();
      onShareRejected?.(response.code);
    }

    function stop() {
      if (stopped) return;
      // 5. Tell the server + peers we stopped, then run the same local
      // teardown a rejected share uses.
      const id = crewId as string;
      const connected = socket!.connected;
      if (connected) socket!.emit('location:stop', { _v: 1, crewId: id });
      teardownLocal();
      if (!connected) return noteUnsentStop(id);
      // A dead line says connected until its ping runs out, and it loses what was sent. So a drop soon after the stop counts as not sent.
      const sentAt = Date.now();
      const onDrop = () => {
        socket!.off('disconnect', onDrop);
        if (Date.now() - sentAt < DEAD_LINE_MS) noteUnsentStop(id);
      };
      socket!.on('disconnect', onDrop);
    }

    return stop;
    // crewId / enabled / socket / expiresAt / shareBattery identity changes re-run the effect
    // (cleanup stops the old session). The caller must pass a watchPosition, onError and
    // onShareRejected whose first versions stay valid for the whole session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, crewId, enabled, expiresAt, shareBattery]);
}
