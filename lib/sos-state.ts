// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * SOS: cluster-wide active-state and "seen by" tracking in Redis (L3).
 *
 * SECURITY (audit 2026-06-06 L3): /sos/clear had no active-SOS guard, so a
 * member could spam clear → DND-bypassing sos:cleared broadcasts; and the
 * per-process SOS_RAISE_LIMIT drifts under PM2. Track each raiser's active SOS
 * in Redis so (a) clear is a no-op when that SOS is not active and (b) the raise
 * throttle is cluster-wide. Best-effort: when Redis is unavailable the in-handler
 * SOS_RAISE_LIMIT + coarse rateLimit() middleware remain the bound and clear is
 * allowed (fail-open) so a safety action is never silently blocked.
 */

const SOS_ACTIVE_TTL_MS = 60 * 60 * 1000; // an SOS auto-expires after 1h if never cleared

// One hash per crew, field = raiser userId, value = the JSON `sos:raised`
// payload, so each raiser's SOS is tracked and cleared on its own.
// New key name (not `sos:active:`) avoids WRONGTYPE against the old string key during rollout.
const sosRaisersKey = (crewId: any) => `sos:raisers:${crewId}`;

/**
 * Mark one raiser's SOS active (raise). Stores the `sos:raised` payload (coarse
 * position only) under the raiser's userId and refreshes the key's 1h expiry.
 * Returns `{ active: true }` when stored; `{ active: false }` when Redis is
 * unavailable or throws.
 */
export async function markSosActive(redis: any, crewId: any, entry: any) {
  if (!redis || !crewId || !entry?.userId) return { active: false };
  try {
    const key = sosRaisersKey(crewId);
    await redis.hset(key, entry.userId, JSON.stringify(entry));
    await redis.pexpire(key, SOS_ACTIVE_TTL_MS);
    return { active: true };
  } catch {
    return { active: false };
  }
}

/**
 * Merge a late position into one raiser's active SOS (send first, locate later).
 * Returns `{ active: false }` when that raiser has no active SOS, `{ unknown: true }`
 * when Redis is unavailable, else `{ active: true }`. Never revives a cleared SOS.
 */
export async function updateSosPosition(redis: any, crewId: any, raiserId: any, position: any) {
  if (!redis || !crewId || !raiserId) return { unknown: true };
  try {
    const key = sosRaisersKey(crewId);
    const raw = await redis.hget(key, raiserId);
    if (!raw) return { active: false };
    await redis.hset(key, raiserId, JSON.stringify({ ...JSON.parse(raw), position }));
    return { active: true };
  } catch {
    return { unknown: true };
  }
}

/**
 * Atomically clear one raiser's SOS. Returns:
 *   - `{ wasActive: true }`  → that raiser's SOS was active and is now cleared
 *   - `{ wasActive: false }` → nothing was active for them (caller should 409 / no-op)
 *   - `{ unknown: true }`    → Redis unavailable; caller should fail-open
 */
export async function clearSosActive(redis: any, crewId: any, raiserId: any) {
  if (!redis || !crewId || !raiserId) return { unknown: true };
  try {
    const removed = await redis.hdel(sosRaisersKey(crewId), raiserId);
    return { wasActive: removed > 0 };
  } catch {
    return { unknown: true };
  }
}

/**
 * Read a crew's active SOS entries (the late-joiner read), newest first.
 * Skips values that fail to parse and entries older than SOS_ACTIVE_TTL_MS
 * (the hash TTL is refreshed per raise, so one raiser can outlive another).
 * Returns `null` when Redis is unavailable or throws: "cannot tell" must not read as "no SOS".
 */
export async function listActiveSos(redis: any, crewId: any, now: number): Promise<any[] | null> {
  if (!redis || !crewId) return null;
  try {
    const raw = (await redis.hgetall(sosRaisersKey(crewId))) || {};
    const entries: any[] = [];
    for (const value of Object.values(raw)) {
      let entry: any;
      try {
        entry = JSON.parse(value as string);
      } catch {
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      // NaN (missing/bad raisedAt) fails the comparison and is dropped.
      if (!(now - Date.parse(entry.raisedAt) <= SOS_ACTIVE_TTL_MS)) continue;
      entries.push(entry);
    }
    return entries.sort((a, b) => Date.parse(b.raisedAt) - Date.parse(a.raisedAt));
  } catch {
    return null;
  }
}

/**
 * Is this raiser's SOS active? `true` / `false`, or `null` when Redis is
 * unavailable or throws (caller decides how to fail open).
 */
export async function isSosActive(redis: any, crewId: any, raiserId: any): Promise<boolean | null> {
  if (!redis || !crewId || !raiserId) return null;
  try {
    return (await redis.hexists(sosRaisersKey(crewId), raiserId)) === 1;
  } catch {
    return null;
  }
}

// "Seen by": one hash per SOS, field = viewer userId, value = viewer username.
const sosSeenKey = (crewId: any, raiserId: any) => `sos:seen:${crewId}:${raiserId}`;

interface SosViewer {
  userId: string;
  username: string;
}

function toViewers(raw: Record<string, string> | null | undefined): SosViewer[] {
  return Object.entries(raw || {})
    .map(([userId, username]) => ({ userId, username: String(username) }))
    .sort((a, b) => a.username.localeCompare(b.username));
}

/**
 * Read who has seen one raiser's SOS, sorted by username. Returns `[]` when
 * Redis is unavailable or throws.
 */
export async function listSosSeen(redis: any, crewId: any, raiserId: any): Promise<SosViewer[]> {
  if (!redis || !crewId || !raiserId) return [];
  try {
    return toViewers(await redis.hgetall(sosSeenKey(crewId, raiserId)));
  } catch {
    return [];
  }
}

/**
 * Record that `viewer` saw one raiser's SOS and refresh the 1h expiry. Returns
 * the full seen list, or `null` when Redis is unavailable or throws.
 */
export async function markSosSeen(redis: any, crewId: any, raiserId: any, viewer: SosViewer): Promise<SosViewer[] | null> {
  if (!redis || !crewId || !raiserId || !viewer?.userId) return null;
  try {
    const key = sosSeenKey(crewId, raiserId);
    await redis.hset(key, viewer.userId, viewer.username);
    await redis.pexpire(key, SOS_ACTIVE_TTL_MS);
    return toViewers(await redis.hgetall(key));
  } catch {
    return null;
  }
}

/** Drop one raiser's seen list (after a clear). Best-effort; the TTL reaps it anyway. */
export async function clearSosSeen(redis: any, crewId: any, raiserId: any): Promise<void> {
  if (!redis || !crewId || !raiserId) return;
  try {
    await redis.del(sosSeenKey(crewId, raiserId));
  } catch {
    /* TTL will reap it */
  }
}
