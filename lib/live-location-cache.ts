// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Live-location late-joiner snapshot cache (Phase 3C).
 *
 * EPHEMERAL by construction. Live crew positions are NEVER written to Postgres
 * (see routes/socket.ts + tests/integration-live-location.test.ts). This module
 * adds a short-TTL Redis cache of each crew's *last-known* sharing positions so
 * a freshly-opened app can render peers IMMEDIATELY on join instead of waiting
 * for the next ~10s `location:update` tick.
 *
 * Storage: one Redis HASH per crew, `loc:pos:<crewId>`, field = sharer userId,
 * value = the exact `location:peer-update` payload (JSON). The whole key carries
 * a PEXPIRE refreshed on every write, so once a crew stops sharing cluster-wide
 * the cache self-expires. Individual sharers are HDEL'd on stop / leave /
 * disconnect / revoke; any field that nonetheless lingers is dropped at read
 * time by the staleness filter in `assembleSnapshot` — so a stale fix can never
 * be served as if live.
 *
 * Fail-open + best-effort: every Redis op is wrapped so a Redis outage degrades
 * to "no snapshot" (peers simply arrive on the next live tick, exactly as
 * today). Keys are passed UNPREFIXED — the ioredis client applies REDIS_PREFIX
 * (matches the registerSharingSocket / rate-limit convention).
 *
 * Privacy: the cache is scoped identically to the live broadcast — only members
 * who are CURRENTLY sharing ever have a field — so the snapshot honors the same
 * opt-in model (a viewer-only or stopped member is never included), and nothing
 * here touches disk on the client or persists on the server.
 *
 * Also here: the per-user cap on concurrently sharing sockets (`loc:sharing:<userId>`)
 * and the share-window check, which the socket and HTTP paths both use.
 */

import type { LocationPeerUpdatePayload } from './types/contracts.js';
import { createLogger } from './logger.js';
import { LIVE_LOCATION, LIVE_SHARE_MAX_MS } from '../packages/shared/src/constants/config.js';

const log = createLogger('live-location-cache');

/** Whole-key TTL on the crew hash (PEXPIRE, refreshed on every write). */
export const POSITION_TTL_MS = LIVE_LOCATION.STALE_MS;

/** Default freshness window for what a snapshot returns. */
const SNAPSHOT_FRESH_MS = POSITION_TTL_MS;

/** Longest share window a client may claim. */
export const MAX_SHARE_WINDOW_MS = LIVE_SHARE_MAX_MS;

/** capturedAt may not be more than this far in the past relative to server time. */
const CAPTURED_AT_MAX_AGE_MS = 60_000;
/** ...nor more than this far in the future (clock skew tolerance). */
const CAPTURED_AT_MAX_SKEW_MS = 30_000;

/**
 * Clamp a client-supplied `capturedAt` to a small window around server time
 * (L4): a client must not be able to appear perpetually "live · N ago" nor
 * stamp a future fix. Returns an ISO string clamped to [now-MAXAGE, now+SKEW].
 * Falls back to `serverNowIso` if the input is unparseable.
 */
export function clampCapturedAt(capturedAt: any, serverNow: number, serverNowIso: string): string {
  const t = Date.parse(capturedAt);
  if (!Number.isFinite(t)) return serverNowIso;
  const lo = serverNow - CAPTURED_AT_MAX_AGE_MS;
  const hi = serverNow + CAPTURED_AT_MAX_SKEW_MS;
  if (t < lo) return new Date(lo).toISOString();
  if (t > hi) return new Date(hi).toISOString();
  return new Date(t).toISOString();
}

/**
 * Whether a fix was taken more than STALE_MS ago, so relaying it would show an old place as the current one: app
 * versions still in use send their last fix again after a reconnect. A phone with a slow clock looks the same, so
 * this needs proof that the user's clock is right: a current fix in the last share window. Without proof, or without
 * Redis, the fix goes out with the clamped time.
 * shortcut: the proof is per user, so a second device with a slow clock is held back; key it by session if that shows up.
 */
export async function isOldFix(redis: any, userId: string, capturedAt: string, nowMs: number): Promise<boolean> {
  if (!redis) return false;
  const key = `loc:clock:${userId}`;
  try {
    if (nowMs - Date.parse(capturedAt) > LIVE_LOCATION.STALE_MS) return !!(await redis.get(key));
    await redis.set(key, '1', 'PX', MAX_SHARE_WINDOW_MS);
  } catch (err: any) {
    log.warn('live fix age check failed', { error: err?.message });
  }
  return false;
}

/** The sender-supplied fields of one live fix, as validated by the socket and HTTP schemas. */
interface PeerUpdateFix {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  battery?: number;
  lowPower?: boolean;
  expiresAt?: string;
  capturedAt: string;
}

/**
 * Build the `location:peer-update` payload for one fix. The socket share,
 * socket update and HTTP relay all call this so a new field is added once.
 * Optional fields pass through untouched; capturedAt is clamped (L4).
 */
export function buildPeerUpdatePayload(
  who: { crewId: string; userId: string; username: string },
  fix: PeerUpdateFix,
  nowMs: number,
): LocationPeerUpdatePayload {
  const serverAt = new Date(nowMs).toISOString();
  return {
    _v: 1,
    crewId: who.crewId,
    userId: who.userId,
    username: who.username,
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy,
    heading: fix.heading,
    speed: fix.speed,
    battery: fix.battery,
    lowPower: fix.lowPower,
    expiresAt: fix.expiresAt,
    capturedAt: clampCapturedAt(fix.capturedAt, nowMs, serverAt),
    serverAt,
  };
}

function positionsKey(crewId: string): string {
  return `loc:pos:${crewId}`;
}

/**
 * Cache a sharer's latest position for late-joiner snapshots. Best-effort:
 * swallows all errors (the live broadcast already happened; the cache is a
 * pure optimization). No-op when redis / crewId / userId is missing.
 */
export async function writeLivePosition(
  redis: any,
  crewId: string,
  payload: LocationPeerUpdatePayload,
): Promise<void> {
  if (!redis || !crewId || !payload || !payload.userId) return;
  try {
    const key = positionsKey(crewId);
    const pipeline = redis.pipeline();
    pipeline.hset(key, payload.userId, JSON.stringify(payload));
    pipeline.pexpire(key, POSITION_TTL_MS);
    await pipeline.exec();
  } catch (err: any) {
    // ephemeral cache — never block the live path on a Redis hiccup
    log.warn('live position write failed', { crewId, error: err?.message });
  }
}

/**
 * Remove a sharer's cached position (on stop / leave / disconnect / revoke) so
 * the next snapshot doesn't show a member who is no longer sharing. Best-effort;
 * the field's TTL reaps it anyway if this fails.
 */
export async function dropLivePosition(redis: any, crewId: string, userId: string): Promise<void> {
  if (!redis || !crewId || !userId) return;
  try {
    await redis.hdel(positionsKey(crewId), userId);
  } catch (err: any) {
    // TTL will reap it
    log.warn('live position drop failed', { crewId, error: err?.message });
  }
}

export interface LivePosition {
  lat: number;
  lng: number;
  accuracy?: number;
  capturedAt: string;
}

/**
 * One sharer's cached position, or `null` when it is missing, malformed or
 * older than POSITION_TTL_MS (by `serverAt`). Swallows Redis errors. Used by a
 * missed check-in timer to attach the freshest known fix to its SOS.
 */
export async function readLivePosition(
  redis: any,
  crewId: string,
  userId: string,
  now: number = Date.now(),
): Promise<LivePosition | null> {
  if (!redis || !crewId || !userId) return null;
  try {
    const raw = await redis.hget(positionsKey(crewId), userId);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !isFiniteNumber(obj.lat) || !isFiniteNumber(obj.lng)) return null;
    const serverMs = Date.parse(obj.serverAt);
    if (!Number.isFinite(serverMs) || now - serverMs > POSITION_TTL_MS) return null;
    return {
      lat: obj.lat,
      lng: obj.lng,
      accuracy: optionalFiniteNumber(obj.accuracy),
      capturedAt: typeof obj.capturedAt === 'string' ? obj.capturedAt : obj.serverAt,
    };
  } catch {
    return null;
  }
}

/** A raw cache entry as read back from the Redis hash (value is JSON text). */
interface SnapshotEntry {
  userId: string;
  value: string | Record<string, unknown> | null | undefined;
}

interface AssembleSnapshotOptions {
  /** Epoch ms "now" used for the staleness cutoff. */
  now: number;
  /** Exclude this user (the requester renders their own marker locally). */
  selfUserId?: string | null;
  /** Drop fixes whose serverAt is older than this (defaults to ~STALE_MS). */
  freshMs?: number;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function optionalFiniteNumber(v: unknown): number | undefined {
  return isFiniteNumber(v) ? v : undefined;
}

/**
 * PURE: turn raw crew-hash entries into a clean, validated, privacy-filtered
 * array of peer-update payloads for the `location:sync` ack.
 *
 * Drops: malformed JSON, entries missing required fields (userId / crewId /
 * serverAt / finite lat,lng), the requester's own entry, and any fix older than
 * `freshMs` (so a lingering field is never served as if live). Only whitelisted
 * fields are emitted — no unexpected key written into the cache can leak.
 */
export function assembleSnapshot(
  entries: SnapshotEntry[],
  { now, selfUserId, freshMs = SNAPSHOT_FRESH_MS }: AssembleSnapshotOptions,
): LocationPeerUpdatePayload[] {
  const peers: LocationPeerUpdatePayload[] = [];
  for (const entry of entries) {
    if (!entry) continue;
    let obj: any = entry.value;
    if (typeof obj === 'string') {
      try {
        obj = JSON.parse(obj);
      } catch {
        continue; // malformed JSON — skip
      }
    }
    if (!obj || typeof obj !== 'object') continue;

    const userId = typeof obj.userId === 'string' && obj.userId ? obj.userId : entry.userId;
    if (!userId || typeof userId !== 'string') continue;
    if (selfUserId && userId === selfUserId) continue; // exclude self

    const crewId = typeof obj.crewId === 'string' ? obj.crewId : '';
    const serverAt = typeof obj.serverAt === 'string' ? obj.serverAt : '';
    if (!crewId || !serverAt) continue;
    if (!isFiniteNumber(obj.lat) || !isFiniteNumber(obj.lng)) continue;

    // Staleness: drop anything older than the freshness window so a lingering
    // (un-HDEL'd) field is never served. Unparseable serverAt → treat as stale.
    const serverMs = Date.parse(serverAt);
    if (!Number.isFinite(serverMs) || now - serverMs > freshMs) continue;

    const username = typeof obj.username === 'string' ? obj.username : '';
    const capturedAt = typeof obj.capturedAt === 'string' ? obj.capturedAt : serverAt;
    // Phase 4C cues: carry the optional battery / low-power / share-window fields
    // through the snapshot so a late-joiner sees the same chips as a live peer.
    // The full payload is written to the cache verbatim (writeLivePosition), so
    // these are present whenever the live source supplied them; only emit the
    // whitelisted, type-checked values.
    const lowPower = typeof obj.lowPower === 'boolean' ? obj.lowPower : undefined;
    const expiresAt = typeof obj.expiresAt === 'string' ? obj.expiresAt : undefined;

    peers.push({
      _v: 1,
      crewId,
      userId,
      username,
      lat: obj.lat,
      lng: obj.lng,
      accuracy: optionalFiniteNumber(obj.accuracy),
      heading: optionalFiniteNumber(obj.heading),
      speed: optionalFiniteNumber(obj.speed),
      battery: optionalFiniteNumber(obj.battery),
      lowPower,
      expiresAt,
      capturedAt,
      serverAt,
    });
  }
  return peers;
}

/**
 * Read + assemble a crew's late-joiner snapshot in one call. Fail-open: returns
 * [] on any Redis error or when redis / crewId is missing, so a snapshot request
 * never errors the join path.
 */
export async function readLiveSnapshot(
  redis: any,
  crewId: string,
  opts: AssembleSnapshotOptions,
): Promise<LocationPeerUpdatePayload[]> {
  if (!redis || !crewId) return [];
  try {
    const raw = (await redis.hgetall(positionsKey(crewId))) || {};
    const entries: SnapshotEntry[] = Object.entries(raw).map(([userId, value]) => ({
      userId,
      value: value as string,
    }));
    return assembleSnapshot(entries, opts);
  } catch (err: any) {
    log.warn('live snapshot read failed', { crewId, error: err?.message });
    return [];
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Live-location: cluster-wide concurrent-sharing-socket cap (M3)
// ─────────────────────────────────────────────────────────────────────────
//
// SECURITY (audit 2026-06-06 M3): the per-message LOCATION_UPDATE_LIMIT only
// bounds a single socket's fire-rate. A user opening K sockets (one share each)
// could still fan K×12/min into the crew room. Cap the number of *concurrently
// sharing* sockets per user cluster-wide via a short-TTL Redis set so the abuse
// ceiling is bounded regardless of how many workers the sockets land on. Best
// effort: when Redis is unavailable we allow (the H1/M2 membership controls and
// the per-socket limiter still apply).
const MAX_CONCURRENT_SHARING_SOCKETS = 3;
const SHARING_SOCKET_TTL_MS = 5 * 60 * 1000; // refreshed on every share and every accepted update

/**
 * Register a sharing socket for a user and report whether the per-user
 * concurrent-sharing cap is exceeded. Uses a Redis sorted set keyed by userId
 * (score = expiry) so stale/disconnected sockets age out without explicit
 * cleanup. Returns `{ allowed: true }` (fail-open) when Redis is unavailable.
 * @param redis - shared ioredis client (or null)
 * @param userId - sharer's user id
 * @param socketId - the sharing socket's id
 */
export async function registerSharingSocket(redis: any, userId: any, socketId: any) {
  if (!redis || !userId || !socketId) return { allowed: true, count: 0 };
  try {
    const key = `loc:sharing:${userId}`;
    const now = Date.now();
    const pipeline = redis.pipeline();
    pipeline.zremrangebyscore(key, 0, now); // drop expired socket entries
    pipeline.zadd(key, now + SHARING_SOCKET_TTL_MS, socketId);
    pipeline.zcard(key);
    pipeline.pexpire(key, SHARING_SOCKET_TTL_MS);
    const results = await pipeline.exec();
    const count = (results?.[2]?.[1] as number) || 0;
    const allowed = count <= MAX_CONCURRENT_SHARING_SOCKETS;
    // A rejected socket must not hold a slot for the TTL.
    if (!allowed) await redis.zrem(key, socketId);
    return { allowed, count };
  } catch {
    return { allowed: true, count: 0 };
  }
}

// Clock-skew allowance on the far end of the share window.
const EXPIRES_AT_SKEW_MS = 60_000;

/** Time-box check shared by the HTTP and socket paths. An absent expiresAt is allowed. */
export function shareWindowError(expiresAt: string | undefined, nowMs: number): 'ended' | 'too-long' | null {
  if (!expiresAt) return null;
  const exp = Date.parse(expiresAt);
  if (exp <= nowMs) return 'ended';
  if (exp > nowMs + MAX_SHARE_WINDOW_MS + EXPIRES_AT_SKEW_MS) return 'too-long';
  return null;
}

/**
 * Remove a sharing socket from the per-user set (on stop/leave/disconnect).
 * Best-effort; failures are swallowed (the TTL ages the entry out anyway).
 */
export async function unregisterSharingSocket(redis: any, userId: any, socketId: any) {
  if (!redis || !userId || !socketId) return;
  try {
    await redis.zrem(`loc:sharing:${userId}`, socketId);
  } catch {
    /* TTL will reap it */
  }
}
