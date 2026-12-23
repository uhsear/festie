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
 *
 * A raise or clear that Redis did not take waits in process memory: every read
 * applies it, and it is retried until Redis stores it or the SOS would expire.
 */

const SOS_ACTIVE_TTL_MS = 60 * 60 * 1000; // an SOS auto-expires after 1h if never cleared

// One hash per crew, field = raiser userId, value = the JSON `sos:raised`
// payload, so each raiser's SOS is tracked and cleared on its own.
// New key name (not `sos:active:`) avoids WRONGTYPE against the old string key during rollout.
const sosRaisersKey = (crewId: any) => `sos:raisers:${crewId}`;

const SOS_RETRY_MS = 5_000;

/** The latest raise (`entry`) or clear (`entry: null`) of one raiser that Redis has not confirmed. */
interface SosWrite {
  crewId: string;
  raiserId: string;
  entry: any;
  at: number;
  /** Raises only. One object for every copy of the raise, so an ack in progress marks the current copy too. */
  oldSeen?: { dropped: boolean };
}

// shortcut: a process restart loses the waiting writes; move them to Postgres if that ever matters.
const unsavedByClient = new WeakMap<object, Map<string, SosWrite>>();
const writeKey = (crewId: string, raiserId: string) => `${crewId}:${raiserId}`;

function unsavedWrites(redis: any): Map<string, SosWrite> {
  let unsaved = unsavedByClient.get(redis);
  if (!unsaved) unsavedByClient.set(redis, (unsaved = new Map()));
  return unsaved;
}

/** Send a raise or clear to Redis. Returns the HDEL count (0 for a raise), or `null` when it failed and will be retried. */
async function saveWrite(redis: any, write: SosWrite): Promise<number | null> {
  // Recorded before the first await, so a read or an opposite write in the meantime already sees it.
  unsavedWrites(redis).set(writeKey(write.crewId, write.raiserId), write);
  return sendWrite(redis, write);
}

async function sendWrite(redis: any, write: SosWrite): Promise<number | null> {
  const { crewId, raiserId, entry } = write;
  const key = sosRaisersKey(crewId);
  try {
    let removed = 0;
    if (entry) {
      await redis.hset(key, raiserId, JSON.stringify(entry));
      await redis.pexpire(key, SOS_ACTIVE_TTL_MS);
    } else {
      removed = await redis.hdel(key, raiserId);
    }
    forgetWrite(redis, write);
    return removed;
  } catch {
    retryLater(redis, write);
    return null;
  }
}

/** Drop a write, unless a newer one for the same raiser replaced it. */
function forgetWrite(redis: any, write: SosWrite) {
  if (isLatest(redis, write)) unsavedWrites(redis).delete(writeKey(write.crewId, write.raiserId));
}

function isLatest(redis: any, write: SosWrite): boolean {
  return unsavedWrites(redis).get(writeKey(write.crewId, write.raiserId)) === write;
}

function retryLater(redis: any, write: SosWrite) {
  setTimeout(() => void retryWrite(redis, write), SOS_RETRY_MS).unref();
}

async function retryWrite(redis: any, write: SosWrite): Promise<void> {
  if (Date.now() - write.at > SOS_ACTIVE_TTL_MS) return forgetWrite(redis, write);
  if (!isLatest(redis, write)) return;
  try {
    const raw = await redis.hget(sosRaisersKey(write.crewId), write.raiserId);
    // Another worker stored a newer SOS since: an old clear must not remove it.
    if (raw && Date.parse(JSON.parse(raw).raisedAt) > write.at) return forgetWrite(redis, write);
  } catch {
    return retryLater(redis, write);
  }
  if (!isLatest(redis, write)) return;
  dropOldSeen(redis, write);
  await sendWrite(redis, write);
}

/**
 * The seen list could not be dropped during the outage either, and old viewers must not count for a new SOS.
 * Once markSosSeen has dropped it, the list holds acks for this raise and must stay.
 */
function dropOldSeen(redis: any, write: SosWrite) {
  if (!write.oldSeen?.dropped) void clearSosSeen(redis, write.crewId, write.raiserId);
}

/**
 * Mark one raiser's SOS active (raise). Stores the `sos:raised` payload (coarse
 * position only) under the raiser's userId and refreshes the key's 1h expiry.
 * Returns `{ active: true }` when stored; `{ active: false }` when Redis is
 * unavailable or throws.
 */
export async function markSosActive(redis: any, crewId: any, entry: any) {
  if (!redis || !crewId || !entry?.userId) return { active: false };
  const stored = await saveWrite(redis, {
    crewId,
    raiserId: entry.userId,
    entry,
    at: Date.now(),
    oldSeen: { dropped: false },
  });
  return { active: stored !== null };
}

/**
 * Merge a late position into one raiser's active SOS (send first, locate later).
 * Returns `{ active: false }` when that raiser has no active SOS, `{ unknown: true }`
 * when Redis is unavailable, else `{ active: true }`. Never revives a cleared SOS.
 */
export async function updateSosPosition(redis: any, crewId: any, raiserId: any, position: any) {
  if (!redis || !crewId || !raiserId) return { unknown: true };
  const waiting = unsavedWrites(redis).get(writeKey(crewId, raiserId));
  if (waiting) {
    if (!waiting.entry) return { active: false };
    dropOldSeen(redis, waiting);
    await saveWrite(redis, { ...waiting, entry: { ...waiting.entry, position } });
    return { active: true };
  }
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
  const waiting = unsavedWrites(redis).get(writeKey(crewId, raiserId));
  const removed = await saveWrite(redis, { crewId, raiserId, entry: null, at: Date.now() });
  // A waiting write is newer than Redis, so it decides whether an SOS was active.
  if (waiting) return { wasActive: waiting.entry !== null };
  return removed === null ? { unknown: true } : { wasActive: removed > 0 };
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
    for (const write of unsavedWrites(redis).values()) {
      if (write.crewId !== crewId) continue;
      if (write.entry) raw[write.raiserId] = JSON.stringify(write.entry);
      else delete raw[write.raiserId];
    }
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
  const waiting = unsavedWrites(redis).get(writeKey(crewId, raiserId));
  if (waiting) return waiting.entry !== null;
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
    const oldSeen = unsavedWrites(redis).get(writeKey(crewId, raiserId))?.oldSeen;
    if (oldSeen && !oldSeen.dropped) {
      await redis.del(key);
      oldSeen.dropped = true;
    }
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
