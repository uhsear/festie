// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Real-time Socket.IO handlers for presence and live updates
 * Inbound events handled here: join:festival, leave:festival, join:crew,
 * leave:crew, reconnect:restore, disconnect, location:share, location:update,
 * location:stop, location:sync.
 *
 * AUDIT FINDING (2026-04-14, DEFERRED FIX AGENT 1):
 *   lib/rate-limiting.js exports per-event socket limiters:
 *     PICK_SET_LIMIT, NOTE_ADD_LIMIT, STATUS_UPDATE_LIMIT, PRESENCE_UPDATE_LIMIT
 *   These are NOT wired here because `pick:set`, `note:add`, `status:update`,
 *   and `presence:update` are NOT inbound Socket.IO events in this codebase —
 *   they are server-side broadcast names emitted outward after HTTP route
 *   mutations (picks, notes, statuses) succeed. Clients send those mutations
 *   over HTTP where the existing `rateLimit(max, scope)` middleware already
 *   guards them.
 *
 *   If a future refactor moves these mutations to inbound Socket.IO events,
 *   wire the limiters like so inside the corresponding socket.on handler:
 *
 *     import { PICK_SET_LIMIT } from '../lib/rate-limiting.js';
 *     const userId = socket.data.userId;
 *     if (userId) {
 *       const check = PICK_SET_LIMIT.consume(userId);
 *       if (!check.allowed) {
 *         socket.emit('error', { message: 'Pick rate limit exceeded', resetAt: check.resetAt });
 *         return;
 *       }
 *     }
 *
 *   Existing join/leave/reconnect flows continue to use `consumeSocketRateLimit`
 *   from the rateLimiters factory (keyed by SOCKET_JOIN_RATE_LIMIT /
 *   SOCKET_LEAVE_RATE_LIMIT) as before — no behavioral change.
 */

import crypto from 'crypto';
import { z } from 'zod';
import { generateTraceId, propagateTraceId } from '../lib/tracing.js';
import { schemas } from '../lib/schemas.js';
import {
  LOCATION_UPDATE_LIMIT,
  registerSharingSocket,
  shareWindowError,
  unregisterSharingSocket,
} from '../lib/rate-limiting.js';
import {
  writeLivePosition,
  dropLivePosition,
  readLiveSnapshot,
  buildPeerUpdatePayload,
  MAX_SHARE_WINDOW_MS,
} from '../lib/live-location-cache.js';
import { noteBatteryLevel } from '../lib/battery-low.js';
import type { LocationPeerStoppedReason } from '../packages/shared/src/types/socket-events.js';
import type { AppConfig } from '../lib/config.js';
import { crewDeltaRoom, type SocketEmitter } from '../lib/emitter.js';
import type { createLogger } from '../lib/logger.js';
import { presenceDeltaRoom, resetCrewMembershipCache } from '../lib/presence.js';
import type { createPresenceManager, PresenceIo, RealtimeSocket } from '../lib/presence.js';
import type { AppState, RouteDeps, Stores } from '../lib/types/app-context.js';

type Log = ReturnType<typeof createLogger>;
type Ack = (response: unknown) => void;
type PresenceManager = ReturnType<typeof createPresenceManager>;

/** The slice of the Socket.IO `Server` these handlers use; tests pass a fake. */
type HandlerIo = PresenceIo & {
  on(event: 'connection', listener: (socket: RealtimeSocket) => void): unknown;
  in(room: string): { fetchSockets(): Promise<unknown[]> };
  sockets: { adapter: { rooms: Map<string, { size: number }> } };
  engine?: { clientsCount: number };
};

interface SocketSession {
  userId: string;
  username: string;
}

type JoinResult =
  | { ok: false; error: string; code?: string; disconnect?: boolean }
  | { ok: true; session: SocketSession; profile: { id: string } };

/** What `setupSocketHandlers` reads from the route deps. */
interface SocketHandlerDeps
  extends Pick<
    PresenceManager,
    'removeSocketPresence' | 'clearSocketSession' | 'leaveFestivalRealtime' | 'disconnectSocket' | 'emitPresence' | 'setSocketPresence'
  > {
  config: AppConfig;
  log: Log;
  state: { metrics?: AppState['metrics']; timers?: AppState['timers'] };
  io: HandlerIo;
  resolveSocketToken: (socket: RealtimeSocket, explicitToken: string | null | undefined, cookieName: string) => string | null;
  validateUserSession: (token: string | null) => Promise<SocketSession | null>;
  getFestivalById: (id: string) => Promise<unknown>;
  getUserFestivalProfile: (userId: string, festivalId: string) => Promise<{ id: string } | null>;
  emitter: SocketEmitter;
  stores: Stores;
  consumeSocketRateLimit: (key: string, limit: number) => boolean;
  redis: any;
}

// ════════════════════════════════════════════════════════════════════════════════
// Socket Event Validation Schemas
// ════════════════════════════════════════════════════════════════════════════════

/** Join a festival room to participate in real-time features */
const joinFestivalEventSchema = z
  .object({
    _v: z.number().int().min(1).default(1),
    festivalId: z.string().min(1).max(100),
    userToken: z.string().optional().nullable(),
    presenceDelta: z.boolean().optional().default(false),
  })
  .strip();

/** Reconnect and restore presence state */
const reconnectRestoreEventSchema = z
  .object({
    _v: z.number().int().min(1).default(1),
    festivalId: z.string().min(1).max(100),
    userToken: z.string().optional().nullable(),
  })
  .strip();

/** Join a crew room for real-time crew updates */
const joinCrewEventSchema = z
  .object({
    _v: z.number().int().min(1).default(1),
    crewId: z.string().min(1).max(100),
    profileDelta: z.boolean().optional().default(false),
  })
  .strip();

/** Leave a crew room */
const leaveCrewEventSchema = z
  .object({
    _v: z.number().int().min(1).default(1),
    crewId: z.string().min(1).max(100),
  })
  .strip();

// ════════════════════════════════════════════════════════════════════════════════
// Socket Handler Setup
// ════════════════════════════════════════════════════════════════════════════════

/**
 * Wrap socket ack callback with timeout to prevent hanging responses (#56).
 * On timeout we now (a) surface telemetry via the injected logger — `log` is a
 * handler-scoped dependency, not a module-level binding, so it must be passed in
 * — and (b) still deliver a failure ack so a slow join never leaves the client
 * waiting on a callback that never fires.
 * @param respond - The ack callback from socket event
 * @param log - Structured logger injected from the handler scope
 * @param connectionId - Per-connection id for telemetry correlation
 * @param timeoutMs - Timeout in milliseconds (default: 5000)
 * @returns Wrapped function that enforces timeout
 */
function withAckTimeout(respond: Ack | null, log: Log, connectionId: string, timeoutMs = 5000): Ack {
  if (typeof respond !== 'function') return () => {};
  let called = false;
  const timer = setTimeout(() => {
    if (!called) {
      log?.warn?.('socket ack timeout', { connectionId });
      respond({ ok: false, error: 'Server timeout', code: 'WS_ACK_TIMEOUT' });
      called = true;
    }
  }, timeoutMs);
  return (response) => {
    if (called) return;
    called = true;
    clearTimeout(timer);
    respond(response);
  };
}

// ────────────────────────────────────────────────────────────────────────
// Live-location membership re-check cache (M2). The capturedAt clamp (L4)
// lives in lib/live-location-cache.ts, shared with the HTTP relay.
// ────────────────────────────────────────────────────────────────────────

/** Re-verify crew membership on the streaming path at most this often per socket. */
const MEMBERSHIP_RECHECK_INTERVAL_MS = 15_000;
/** ...or every this-many updates, whichever comes first. */
const MEMBERSHIP_RECHECK_EVERY_N = 20;

/**
 * Setup Socket.IO event handlers
 * Factory function that configures all socket event listeners
 * @param deps - Dependencies injected from server.ts
 * @returns void - Attaches listeners to the io instance in deps
 */
export default function setupSocketHandlers(deps: SocketHandlerDeps | RouteDeps) {
  const {
    config,
    log,
    state,
    io,
    resolveSocketToken,
    validateUserSession,
    getFestivalById,
    getUserFestivalProfile,
    emitter,
    stores,
    removeSocketPresence,
    clearSocketSession,
    leaveFestivalRealtime,
    disconnectSocket,
    consumeSocketRateLimit,
    emitPresence,
    setSocketPresence,
    redis,
  } = deps as SocketHandlerDeps;

  // process.memoryUsage() is a syscall: cache it on the hot path, refresh every 5 s.
  // Created here, not at import, so importing this module starts no timer. The
  // shutdown handler clears everything in state.timers.
  let cachedMemoryUsage = process.memoryUsage();
  const memoryRefreshTimer = setInterval(() => {
    cachedMemoryUsage = process.memoryUsage();
  }, 5_000);
  memoryRefreshTimer.unref();
  state.timers?.push(memoryRefreshTimer);

  /** The user rooms of the members `userId` blocked: a location broadcast leaves them out. */
  async function blockedRoomsOf(userId: string): Promise<string[]> {
    return (await stores.moderation.blockedIds(userId)).map((id: string) => `user:${id}`);
  }

  // ── Shared auth + room join helper ─────────────────────────────────
  // Used by both join:festival and reconnect:restore to avoid ~40 lines
  // of duplicated auth validation, room management, and presence logic.
  /**
   * Authenticate a socket, validate festival membership, join the room,
   * and update presence state.
   */
  async function authenticateAndJoinRoom(socket: RealtimeSocket, festivalId: string, userToken: string | null | undefined, { rateLimitScope, presenceDelta = false }: { rateLimitScope: string; presenceDelta?: boolean }): Promise<JoinResult> {
    // Auth + rate limit BEFORE any DB lookups
    const sessionToken = resolveSocketToken(socket, userToken, config.USER_SESSION_COOKIE);
    const session = await validateUserSession(sessionToken);
    if (!session) {
      // Callers ack first, then disconnect: the disconnect closes the transport, so a later ack arrives as {}.
      return { ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED', disconnect: true };
    }
    if (!consumeSocketRateLimit(`${rateLimitScope}:${session.userId}`, config.SOCKET_JOIN_RATE_LIMIT)) {
      socket.emit('error', { message: 'Realtime rate limit exceeded', code: 'RATE_LIMITED' });
      return { ok: false, error: 'Rate limited', code: 'RATE_LIMITED' };
    }

    // Cheap capacity checks before DB queries
    const heapUsed = cachedMemoryUsage.heapUsed;
    if (heapUsed > config.MAX_HEAP_BYTES * 0.75) {
      return { ok: false, error: 'Server is at capacity', code: 'SERVER_AT_CAPACITY' };
    }
    // fetchSockets spans every node on the Redis adapter; the local map counts one process only.
    const roomSize = await io.in(festivalId).fetchSockets().then(
      (members) => members.length,
      (err: Error) => {
        log.warn('room capacity fetchSockets failed, using local count', { error: err.message, festivalId });
        return io.sockets.adapter.rooms.get(festivalId)?.size || 0;
      },
    );
    if (roomSize >= config.ROOM_CAPACITY_LIMIT) {
      log.warn('room:full', { festivalId, roomSize });
      return { ok: false, error: 'Room is full', code: 'WS_ROOM_FULL' };
    }

    // DB lookups
    if (!(await getFestivalById(festivalId))) {
      return { ok: false, error: 'Festival not found', code: 'FESTIVAL_NOT_FOUND' };
    }
    const profile = await getUserFestivalProfile(session.userId, festivalId);
    if (!profile) {
      return { ok: false, error: 'Not a member of this festival', code: 'NOT_A_MEMBER' };
    }

    // Leave only the PREVIOUS festival room (leaveFestivalRealtime does the
    // socket.leave). Do NOT blanket-leave every room: this socket may also be in
    // its crew:${crewId} room, and evicting it there while socket.data.crewId
    // still points at that crew makes the location:share/sync gates (which only
    // check socket.data.crewId) keep passing while every crew broadcast —
    // sos:raised, location:peer-update — silently misses this socket.
    const previousFestivalId = leaveFestivalRealtime(socket, io);
    if (previousFestivalId && previousFestivalId !== festivalId) emitPresence(previousFestivalId, io);

    // Join new room and set socket state. The user room carries the author's own
    // profile:updated (the offline queue's post-drain re-sync) to every device.
    if (socket.data.userId && socket.data.userId !== session.userId) {
      socket.leave(`user:${socket.data.userId}`);
      socket.leave(presenceDeltaRoom(socket.data.userId));
    }
    socket.join(festivalId);
    socket.join(`user:${session.userId}`);
    // Clients that apply presence:delta opt in here; the rest keep getting presence:update snapshots.
    if (presenceDelta) socket.join(presenceDeltaRoom(session.userId));
    else socket.leave(presenceDeltaRoom(session.userId));
    socket.data.userId = session.userId;
    socket.data.username = session.username;
    socket.data.festivalId = festivalId;
    socket.data.profileId = profile.id;
    socket.data.userSessionToken = sessionToken;
    socket.authenticated = true;

    // setSocketPresence is idempotent per socket id, so a reconnect adds no duplicate.
    setSocketPresence(festivalId, session.userId, session.username, socket.id).catch((err: Error) =>
      // A failed presence write means emitPresence below runs on a stale set
      // and the user is silently absent from who's-online — warn so it's
      // visible in prod, not buried at debug.
      log.warn('setSocketPresence error', { error: err.message, festivalId, userId: session.userId }),
    );
    emitPresence(festivalId, io, session.userId);

    return { ok: true, session, profile };
  }

  // Main Socket.IO connection handler
  io.on('connection', (socket) => {
    // Assign a request ID for tracking this socket connection through its lifecycle
    socket.data.connectionId = crypto.randomUUID();
    // Propagate trace ID from handshake headers or generate new one
    propagateTraceId(socket, (socket.handshake?.headers?.['x-trace-id'] as string | undefined) || generateTraceId());
    const connectionId = socket.data.connectionId;

    if (state.metrics) {
      state.metrics.socketConnections += 1;
      const current = io.engine?.clientsCount || 0;
      if (current > state.metrics.peakConnections) state.metrics.peakConnections = current;
    }

    socket.on('join:festival', async (festivalId: string, data: { _v?: number; userToken?: string | null; presenceDelta?: boolean } | Ack = {}, ack?: Ack) => {
      // Support both (festivalId, ack) and (festivalId, data, ack) signatures
      if (typeof data === 'function') {
        ack = data;
        data = {};
      }
      const respond = withAckTimeout(typeof ack === 'function' ? ack : null, log, connectionId);
      try {
        // Schema validation for join:festival event
        const eventData = { _v: data?._v || 1, festivalId, userToken: data?.userToken || null, presenceDelta: data?.presenceDelta === true };
        const validation = joinFestivalEventSchema.safeParse(eventData);
        if (!validation.success) {
          log.debug('join:festival schema validation failed', { connectionId, errors: validation.error.issues });
          return respond({ ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH', requiredVersion: 1 });
        }

        const { festivalId: validatedFestivalId } = validation.data;
        const result = await authenticateAndJoinRoom(socket, validatedFestivalId, validation.data.userToken, {
          rateLimitScope: 'join',
          presenceDelta: validation.data.presenceDelta,
        });
        if (!result.ok) {
          respond({ ok: false, error: result.error, code: result.code });
          if (result.disconnect) disconnectSocket(socket, io);
          return;
        }
        respond({ ok: true, profileId: result.profile.id });
      } catch (error) {
        log.error('join:festival error', { error: error && (error as Error).message, socketId: socket.id, connectionId });
        respond({ ok: false, error: 'Server error', code: 'SERVER_ERROR' });
      }
    });

    socket.on('leave:festival', () => {
      try {
        const scopeKey = socket.data?.userId ? `leave:${socket.data.userId}` : `leave:${socket.id}`;
        if (!consumeSocketRateLimit(scopeKey, config.SOCKET_LEAVE_RATE_LIMIT)) {
          socket.emit('error', { message: 'Realtime rate limit exceeded', code: 'RATE_LIMITED' });
          return;
        }
        const festivalId = leaveFestivalRealtime(socket, io);
        // Tell peers a sharing marker is gone before the room is left.
        const { crewId, sharingCrewId, userId } = socket.data ?? {};
        if (sharingCrewId) {
          socket.to(`crew:${sharingCrewId}`).emit('location:peer-stopped', { _v: 1, crewId: sharingCrewId, userId, reason: 'left' });
          unregisterSharingSocket(redis, userId, socket.id).catch((err: Error) =>
          log.warn('unregisterSharingSocket failed', { error: err.message, socketId: socket.id }),
        );
          void dropLivePosition(redis, sharingCrewId, userId as string);
        }
        for (const room of socket.rooms) {
          if (room !== socket.id) socket.leave(room);
        }
        // Every crew room is gone, so the location:share/sync gates (which read
        // socket.data.crewId) must refuse until join:crew runs again.
        if (crewId) delete socket.data.crewId;
        delete socket.data.sharingCrewId;
        resetCrewMembershipCache(socket.data);
        if (festivalId) emitPresence(festivalId, io);
      } catch (error) {
        log.error('leave:festival error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
        socket.emit('error', { message: 'Failed to leave festival', code: 'SERVER_ERROR' });
      }
    });

    // ── Crew Room Management ──────────────────────────────────────────
    socket.on('join:crew', async (data: { _v?: number; crewId?: string; profileDelta?: boolean } = {}, ack?: Ack) => {
      const respond = withAckTimeout(typeof ack === 'function' ? ack : null, log, connectionId);
      try {
        const validation = joinCrewEventSchema.safeParse({ _v: data?._v || 1, crewId: data?.crewId || '', profileDelta: data?.profileDelta === true });
        if (!validation.success) return respond({ ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH' });

        const { crewId, profileDelta } = validation.data;
        const sessionToken =
          socket.data?.userSessionToken || resolveSocketToken(socket, null, config.USER_SESSION_COOKIE);
        const session = await validateUserSession(sessionToken);
        if (!session) {
          // Ack first: the disconnect closes the transport, so a later ack arrives as {}.
          respond({ ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' });
          disconnectSocket(socket, io);
          return;
        }
        // eslint-disable-next-line require-atomic-updates -- socket.data is not a shared race target
        socket.data.userSessionToken = sessionToken;

        if (!consumeSocketRateLimit(`crew-join:${session.userId}`, config.SOCKET_JOIN_RATE_LIMIT)) {
          return respond({ ok: false, error: 'Rate limited', code: 'RATE_LIMITED' });
        }

        // Verify crew exists and user is a member
        const crew = await stores.crews.getById(crewId);
        if (!crew) return respond({ ok: false, error: 'Crew not found', code: 'CREW_NOT_FOUND' });
        const membership = await stores.crews.getMember(crewId, session.userId);
        if (!membership) return respond({ ok: false, error: 'Not a member of this crew', code: 'NOT_A_MEMBER' });

        // Leave previous crew room if any
        const prevCrewId = socket.data?.crewId;
        if (prevCrewId && prevCrewId !== crewId) {
          socket.leave(`crew:${prevCrewId}`);
          socket.leave(crewDeltaRoom(prevCrewId));
        }

        socket.join(`crew:${crewId}`);
        // Per socket, never per user: a shipped build on the same account never sends the flag and keeps getting full maps.
        // A later join without the flag (the live-location publisher re-joins) keeps the room, so it never undoes the flag.
        if (profileDelta) socket.join(crewDeltaRoom(crewId));
        // The user room lets a crew broadcast leave this socket out (emitter.toCrew exceptUserIds).
        socket.join(`user:${session.userId}`);
        socket.data.crewId = crewId;
        // The viewer's presence list is crew-scoped, so a new crew changes who they see.
        if (crew.festivalId) emitPresence(crew.festivalId, io);

        log.debug('join:crew', { userId: session.userId, crewId });
        respond({ ok: true, crewId });
      } catch (error) {
        log.error('join:crew error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
        respond({ ok: false, error: 'Server error', code: 'SERVER_ERROR' });
      }
    });

    socket.on('leave:crew', async (data: { _v?: number; crewId?: string } = {}) => {
      try {
        const validation = leaveCrewEventSchema.safeParse({ _v: data?._v || 1, crewId: data?.crewId || '' });
        if (!validation.success) return;

        const { crewId } = validation.data;
        // Verify session still valid
        const sessionToken =
          socket.data?.userSessionToken || resolveSocketToken(socket, null, config.USER_SESSION_COOKIE);
        const session = await validateUserSession(sessionToken);
        if (!session) {
          disconnectSocket(socket, io);
          return;
        }
        // eslint-disable-next-line require-atomic-updates -- socket.data is not a shared race target
        socket.data.userSessionToken = sessionToken;

        if (!consumeSocketRateLimit(`crew-leave:${session.userId}`, config.SOCKET_LEAVE_RATE_LIMIT)) return;

        // If this socket was sharing live GPS to the crew it's leaving, tear that
        // down too (L2): tell peers the marker is gone, clear the sharing stamp,
        // and drop the concurrent-sharing registration BEFORE leaving the room.
        if (socket.data?.sharingCrewId === crewId) {
          socket.to(`crew:${crewId}`).emit('location:peer-stopped', {
            _v: 1,
            crewId,
            userId: session.userId,
            reason: 'left',
          });
          delete socket.data.sharingCrewId;
          unregisterSharingSocket(redis, session.userId, socket.id).catch((err: Error) =>
          log.warn('unregisterSharingSocket failed', { error: err.message, socketId: socket.id }),
        );
          // Phase 3C: evict the cached position on crew-leave.
          void dropLivePosition(redis, crewId, session.userId);
        }

        socket.leave(`crew:${crewId}`);
        socket.leave(crewDeltaRoom(crewId));
        if (socket.data?.crewId === crewId) delete socket.data.crewId;
        // Reset the streaming-path membership cache so a future re-join re-checks.
        resetCrewMembershipCache(socket.data);
      } catch (error) {
        log.error('leave:crew error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
      }
    });

    // ── Live Location (EPHEMERAL — socket-only, NEVER persisted) ───────
    // Opt-in, single-crew-scoped, auto-expiring GPS relay. Positions travel
    // ONLY over Socket.IO to the crew:${crewId} room (the same room join:crew
    // gates). No Postgres writes anywhere in these handlers. Sharing is more
    // sensitive than viewing, so location:share re-verifies crew membership.

    socket.on('location:share', async (data: unknown = {}, ack?: Ack) => {
      const respond = withAckTimeout(typeof ack === 'function' ? ack : null, log, connectionId);
      try {
        if (config.LIVE_LOCATION_ENABLED === false) {
          return respond({ ok: false, error: 'FEATURE_DISABLED', code: 'FEATURE_DISABLED' });
        }
        const validation = schemas.locationShare.safeParse(data);
        if (!validation.success) return respond({ ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH' });
        const { crewId, position, expiresAt } = validation.data;
        if (shareWindowError(expiresAt, Date.now())) return respond({ ok: false, error: 'INVALID_EXPIRY', code: 'INVALID_EXPIRY' });

        // The socket must already be joined to this crew room (join:crew set it).
        if (socket.data?.crewId !== crewId) return respond({ ok: false, error: 'NOT_IN_CREW_ROOM', code: 'NOT_IN_CREW_ROOM' });
        if (!consumeSocketRateLimit(`loc-share:${socket.data.userId || socket.id}`, config.SOCKET_LOCATION_SHARE_RATE_LIMIT)) {
          return respond({ ok: false, error: 'RATE_LIMITED', code: 'RATE_LIMITED' });
        }

        // Re-validate session + membership: sharing live GPS is more sensitive
        // than viewing, and a user who left the crew must not be able to share.
        const sessionToken =
          socket.data?.userSessionToken || resolveSocketToken(socket, null, config.USER_SESSION_COOKIE);
        const session = await validateUserSession(sessionToken);
        if (!session) {
          // Ack first: the disconnect closes the transport, so a later ack arrives as {}.
          respond({ ok: false, error: 'AUTH_REQUIRED', code: 'AUTH_REQUIRED' });
          disconnectSocket(socket, io);
          return;
        }
        const membership = await stores.crews.getMember(crewId, session.userId);
        if (!membership) return respond({ ok: false, error: 'NOT_A_MEMBER', code: 'NOT_A_MEMBER' });

        // M3: cluster-wide cap on concurrently-sharing sockets per user so one
        // user can't multiply the crew-room broadcast budget by opening many
        // sockets. Best-effort (fail-open when Redis is down).
        const sharingCap = await registerSharingSocket(redis, session.userId, socket.id);
        if (!sharingCap.allowed) {
          return respond({ ok: false, error: 'TOO_MANY_SHARING_SOCKETS', code: 'TOO_MANY_SHARING_SOCKETS' });
        }

        /* eslint-disable require-atomic-updates -- socket.data is per-connection, not a shared race target */
        socket.data.userSessionToken = sessionToken;
        socket.data.userId = session.userId;
        socket.data.username = session.username;
        socket.data.sharingCrewId = crewId;
        socket.data.sharingSince = Date.now();
        // The accepted window end: later updates may not outlive it or claim a later one.
        socket.data.sharingUntil = expiresAt ? Date.parse(expiresAt) : socket.data.sharingSince + MAX_SHARE_WINDOW_MS;
        // M2: seed the streaming-path membership re-check cache — membership was
        // just verified above, so the next recheck is N updates / T seconds out.
        socket.data.crewMembershipCheckedAt = Date.now();
        socket.data.crewMembershipUpdateCount = 0;
        // Members this sharer blocked get none of their positions. emitter.clearBlockCache drops it on a block change.
        socket.data.blockedRooms = await blockedRoomsOf(session.userId);
        /* eslint-enable require-atomic-updates */

        // If a first fix is included, broadcast it immediately so peers see the
        // sharer without waiting for the first periodic update tick.
        if (position) {
          const payload = buildPeerUpdatePayload(
            { crewId, userId: session.userId, username: session.username },
            { ...position, expiresAt },
            Date.now(),
          );
          socket.to('crew:' + crewId).except(socket.data.blockedRooms ?? []).emit('location:peer-update', payload);
          // Phase 3C: cache the first fix so a late-joiner snapshot (location:sync)
          // can render this sharer immediately. Ephemeral (Redis-only) + fail-open.
          void writeLivePosition(redis, crewId, payload);
          void noteBatteryLevel({ redis, stores, emitter, log }, payload);
        }

        log.debug('location:share', { userId: session.userId, crewId });
        respond({ ok: true });
      } catch (error) {
        log.error('location:share error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
        respond({ ok: false, error: 'SERVER_ERROR', code: 'SERVER_ERROR' });
      }
    });

    socket.on('location:update', async (data: unknown = {}) => {
      // High-frequency fire-rate path: share already validated membership and
      // stamped socket.data. Drop silently + emit a structured error if the
      // sender isn't actively sharing this crew. A short-TTL membership re-check
      // (M2) self-heals if the sharer was removed mid-stream.
      try {
        if (config.LIVE_LOCATION_ENABLED === false) return;
        const validation = schemas.locationUpdate.safeParse(data);
        if (!validation.success) {
          socket.emit('error', { message: 'Invalid location payload', code: 'SCHEMA_MISMATCH' });
          return;
        }
        const { crewId, lat, lng, accuracy, heading, speed, battery, lowPower, expiresAt, capturedAt } =
          validation.data;

        if (socket.data?.sharingCrewId !== crewId) {
          socket.emit('error', { message: 'Not sharing location to this crew', code: 'NOT_SHARING' });
          return;
        }
        const sharingUntil = socket.data.sharingUntil;
        if (
          shareWindowError(expiresAt, Date.now()) ||
          Date.now() >= sharingUntil! ||
          (expiresAt && Date.parse(expiresAt) > sharingUntil!)
        ) {
          socket.emit('error', { message: 'Share window ended or too long', code: 'INVALID_EXPIRY' });
          return;
        }

        // location:share stamped userId, username and sharingUntil before sharingCrewId could match.
        const userId = socket.data.userId as string;

        // M3: cluster-wide per-user fire-rate cap (Redis-backed, falls back to
        // the per-process limiter when Redis is unavailable). Caps total
        // updates/min/user across all workers, not just this socket.
        const check = await LOCATION_UPDATE_LIMIT.consumeAsync(userId, redis);
        if (!check.allowed) {
          socket.emit('error', { message: 'Location update rate limit exceeded', code: 'RATE_LIMITED' });
          return;
        }
        // Refresh this socket's slot so the sharing-socket cap holds past the TTL.
        const sharingCap = await registerSharingSocket(redis, userId, socket.id);
        if (!sharingCap.allowed) {
          delete socket.data.sharingCrewId;
          socket.emit('error', { message: 'Too many sharing sockets', code: 'TOO_MANY_SHARING_SOCKETS' });
          return;
        }

        // M2: defense-in-depth membership re-check on the stream. Primary fix is
        // H1 room eviction; this self-heals if a sharer kept emitting after being
        // removed. Re-check at most every N updates / T seconds to stay cheap.
        const nowMs = Date.now();
        const updateCount = (socket.data.crewMembershipUpdateCount || 0) + 1;
        socket.data.crewMembershipUpdateCount = updateCount;
        const lastChecked = socket.data.crewMembershipCheckedAt || 0;
        if (updateCount >= MEMBERSHIP_RECHECK_EVERY_N || nowMs - lastChecked >= MEMBERSHIP_RECHECK_INTERVAL_MS) {
          socket.data.crewMembershipUpdateCount = 0;
          socket.data.crewMembershipCheckedAt = nowMs;
          // Reload the blocked list on the same cadence, so a missed clearBlockCache never outlives one interval.
          delete socket.data.blockedRooms;
          const stillMember = await stores.crews.getMember(crewId, userId);
          if (!stillMember) {
            // Tear down: tell peers, clear sharing state, drop registration.
            socket.to('crew:' + crewId).emit('location:peer-stopped', {
              _v: 1,
              crewId,
              userId,
              reason: 'kicked' satisfies LocationPeerStoppedReason,
            });
            delete socket.data.sharingCrewId;
            socket.leave('crew:' + crewId);
            socket.leave(crewDeltaRoom(crewId));
            if (socket.data?.crewId === crewId) delete socket.data.crewId;
            unregisterSharingSocket(redis, userId, socket.id).catch((err: Error) =>
          log.warn('unregisterSharingSocket failed', { error: err.message, socketId: socket.id }),
        );
            // Phase 3C: evict the cached position so the snapshot can't reveal a
            // revoked member's last-known GPS.
            void dropLivePosition(redis, crewId, userId);
            socket.emit('error', { message: 'No longer a member of this crew', code: 'NOT_A_MEMBER' });
            return;
          }
        }

        const payload = buildPeerUpdatePayload(
          { crewId, userId, username: socket.data.username as string },
          { lat, lng, accuracy, heading, speed, battery, lowPower, expiresAt, capturedAt },
          nowMs,
        );
        // Broadcast to the crew room EXCLUDING the sender and the members the sender blocked.
        // eslint-disable-next-line require-atomic-updates -- socket.data is per-connection, not a shared race target
        socket.data.blockedRooms ??= await blockedRoomsOf(userId);
        socket.to('crew:' + crewId).except(socket.data.blockedRooms).emit('location:peer-update', payload);
        // Phase 3C: refresh the late-joiner snapshot cache with this fix.
        void writeLivePosition(redis, crewId, payload);
        void noteBatteryLevel({ redis, stores, emitter, log }, payload);
      } catch (error) {
        log.error('location:update error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
      }
    });

    socket.on('location:stop', (data: unknown = {}, ack?: Ack) => {
      const respond = withAckTimeout(typeof ack === 'function' ? ack : null, log, connectionId);
      try {
        const validation = schemas.locationStop.safeParse(data);
        if (!validation.success) return respond({ ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH' });
        const { crewId } = validation.data;
        const userId = socket.data?.userId;

        // `crewId` is client-supplied and only shape-validated above, so a stop
        // must be proven against a crew this socket was actually admitted to —
        // otherwise any client can spray location:peer-stopped (bearing its real
        // userId) into arbitrary crew rooms and evict peers' cached positions.
        // `socket.data.crewId` is set only after join:crew's membership check and
        // `socket.data.sharingCrewId` only after location:share's, so matching
        // either is proof of admission and needs no extra round-trip on this hot
        // teardown path. Both are accepted because a socket that shared to crew A
        // and later joined crew B must still be able to stop A.
        if (socket.data?.crewId !== crewId && socket.data?.sharingCrewId !== crewId) {
          return respond({ ok: false, error: 'NOT_IN_CREW_ROOM', code: 'NOT_IN_CREW_ROOM' });
        }

        if (socket.data?.sharingCrewId === crewId) {
          delete socket.data.sharingCrewId;
          unregisterSharingSocket(redis, userId, socket.id).catch((err: Error) =>
          log.warn('unregisterSharingSocket failed', { error: err.message, socketId: socket.id }),
        );
        }
        // Phase 3C: evict the cached position so a snapshot won't show a member
        // who just stopped (peer-stopped already tells currently-connected peers).
        if (userId) void dropLivePosition(redis, crewId, userId);

        if (userId) {
          socket.to('crew:' + crewId).emit('location:peer-stopped', {
            _v: 1,
            crewId,
            userId,
            reason: 'stop',
          });
        }
        log.debug('location:stop', { userId, crewId });
        respond({ ok: true });
      } catch (error) {
        log.error('location:stop error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
        respond({ ok: false, error: 'SERVER_ERROR', code: 'SERVER_ERROR' });
      }
    });

    // ── Live Location: late-joiner snapshot (Phase 3C) ─────────────────
    // A freshly-opened app sees an empty map until the next ~10s update tick.
    // On join/subscribe the client emits location:sync to pull all crew members'
    // CURRENT last-known positions at once. Served from the ephemeral Redis TTL
    // cache (NOT Postgres), excluding the requester, and gated as tightly as
    // location:share (re-validates session + membership) because it reveals
    // peers' GPS. Fail-open: any miss/Redis-hiccup returns { ok: false, peers: [] }
    // and positions still arrive on the next live tick — no regression.
    socket.on('location:sync', async (data: unknown = {}, ack?: Ack) => {
      const respond = withAckTimeout(typeof ack === 'function' ? ack : null, log, connectionId);
      try {
        if (config.LIVE_LOCATION_ENABLED === false) {
          return respond({ ok: false, error: 'FEATURE_DISABLED', code: 'FEATURE_DISABLED', peers: [] });
        }
        const validation = schemas.locationSync.safeParse(data);
        if (!validation.success) return respond({ ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH', peers: [] });
        const { crewId } = validation.data;

        // Must already be joined to this crew room (join:crew gated membership).
        if (socket.data?.crewId !== crewId) return respond({ ok: false, error: 'NOT_IN_CREW_ROOM', code: 'NOT_IN_CREW_ROOM', peers: [] });
        if (!consumeSocketRateLimit(`loc-sync:${socket.data.userId || socket.id}`, config.SOCKET_LOCATION_SYNC_RATE_LIMIT)) {
          return respond({ ok: false, error: 'RATE_LIMITED', code: 'RATE_LIMITED', peers: [] });
        }

        // Re-validate session + membership: the snapshot reveals peers' last-known
        // GPS, so a user who left the crew must not be able to pull positions.
        const sessionToken =
          socket.data?.userSessionToken || resolveSocketToken(socket, null, config.USER_SESSION_COOKIE);
        const session = await validateUserSession(sessionToken);
        if (!session) {
          // Ack first: the disconnect closes the transport, so a later ack arrives as {}.
          respond({ ok: false, error: 'AUTH_REQUIRED', code: 'AUTH_REQUIRED', peers: [] });
          disconnectSocket(socket, io);
          return;
        }
        const membership = await stores.crews.getMember(crewId, session.userId);
        if (!membership) return respond({ ok: false, error: 'NOT_A_MEMBER', code: 'NOT_A_MEMBER', peers: [] });

        // Serve last-known positions from the ephemeral Redis cache, excluding
        // the requester (they render their own marker locally).
        // Both ways: no peer the requester blocked, and no peer who blocked the requester.
        const [blockedIds, blockerIds] = await Promise.all([
          stores.moderation.blockedIds(session.userId),
          stores.moderation.blockerIds(session.userId),
        ]);
        const blocked = new Set([...blockedIds, ...blockerIds]);
        const peers = (
          await readLiveSnapshot(redis, crewId, {
            now: Date.now(),
            selfUserId: session.userId,
          })
        ).filter((peer) => !blocked.has(peer.userId));
        log.debug('location:sync', { userId: session.userId, crewId, peerCount: peers.length });
        respond({ ok: true, peers });
      } catch (error) {
        log.error('location:sync error', { error: (error as Error).message, socketId: socket.id, userId: socket.data?.userId });
        respond({ ok: false, error: 'SERVER_ERROR', code: 'SERVER_ERROR', peers: [] });
      }
    });

    // #17: Reconnection recovery — re-auth and rejoin the room. No server gap-fill: the client refetches missed state.
    // Security: Always re-validate session on reconnect (not just initial connection)
    socket.on('reconnect:restore', async (data: { _v?: number; festivalId?: string; userToken?: string | null } = {}, ack?: Ack) => {
      const respond = withAckTimeout(typeof ack === 'function' ? ack : null, log, connectionId);
      try {
        // Schema validation for reconnect:restore event
        const eventData = {
          _v: data?._v || 1,
          festivalId: data?.festivalId || '',
          userToken: data?.userToken || null,
        };
        const validation = reconnectRestoreEventSchema.safeParse(eventData);
        if (!validation.success) {
          log.info('reconnect:restore schema validation failed', { errors: validation.error.issues });
          return respond({ ok: false, error: 'SCHEMA_MISMATCH', code: 'SCHEMA_MISMATCH', requiredVersion: 1 });
        }

        const { festivalId } = validation.data;
        const result = await authenticateAndJoinRoom(socket, festivalId, validation.data.userToken, {
          rateLimitScope: 'restore',
        });
        if (!result.ok) {
          if (result.error === 'Authentication required') {
            log.warn('reconnect:restore session validation failed', { festivalId, socketId: socket.id });
          }
          respond({ ok: false, error: result.error, code: result.code });
          if (result.disconnect) disconnectSocket(socket, io);
          return;
        }

        log.info('reconnect:restore success', { userId: result.session.userId, festivalId });
        respond({
          ok: true,
          profileId: result.profile.id,
        });
      } catch (error) {
        log.error('reconnect:restore error', {
          error: (error as Error).message,
          socketId: socket.id,
          userId: socket.data?.userId,
        });
        respond({ ok: false, error: 'Server error', code: 'SERVER_ERROR' });
      }
    });

    socket.on('disconnect', (reason: string) => {
      try {
        if (state.metrics) state.metrics.socketDisconnections += 1;
        if (reason === 'transport error' || reason === 'transport close') {
          if (state.metrics) state.metrics.socketErrors += 1;
          log.debug('socket transport error', {
            reason,
            userId: socket.data?.userId,
            festivalId: socket.data?.festivalId,
          });
        }
        const festivalId = socket.data?.festivalId;
        // Live-location auto-expire on disconnect: if this socket was sharing,
        // tell the crew room so no ghost marker lingers (enforces foreground-only
        // + auto-stop-on-disconnect). Broadcast BEFORE the socket leaves rooms.
        const sharingCrewId = socket.data?.sharingCrewId;
        const sharingUserId = socket.data?.sharingUserId ?? socket.data?.userId;
        if (sharingCrewId && sharingUserId) {
          socket.to('crew:' + sharingCrewId).emit('location:peer-stopped', {
            _v: 1,
            crewId: sharingCrewId,
            userId: sharingUserId,
            reason: 'disconnect',
          });
          // M3: drop the concurrent-sharing registration for this socket.
          unregisterSharingSocket(redis, sharingUserId, socket.id).catch((err: Error) =>
          log.warn('unregisterSharingSocket failed', { error: err.message, socketId: socket.id }),
        );
          // Phase 3C: evict the cached position so a force-quit sharer's marker
          // isn't served in a later snapshot (the staleness filter is a backstop).
          void dropLivePosition(redis, sharingCrewId, sharingUserId);
        }
        // Crew room cleanup happens automatically when socket disconnects (Socket.IO removes from all rooms)
        removeSocketPresence(socket);
        clearSocketSession(socket);
        if (festivalId) emitPresence(festivalId, io);
      } catch (error) {
        log.error('disconnect cleanup error', {
          error: (error as Error).message,
          socketId: socket.id,
          userId: socket.data?.userId,
        });
      }
    });
  });

  return {};
}
