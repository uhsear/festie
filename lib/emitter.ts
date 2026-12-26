// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * SocketEmitter — centralized real-time broadcast + push notification layer.
 *
 * All Socket.IO emits and push notification triggers flow through here so both
 * HTTP routes and Socket.IO handlers produce identical events. TWA and future
 * mobile clients benefit from the same broadcast contract.
 *
 * Features:
 * - Event versioning (_v field) for backward compatibility with mobile apps
 * - Profile update batching to prevent broadcast storms: the author's devices get one echo after 200ms
 *   of quiet, crew rooms get a leading emit plus one trailing flush per 200ms window
 * - Deep link payloads in push notifications for mobile app navigation
 */

import type { createLogger } from './logger.js';
import type { AppConfig } from './config.js';
import type { createNotificationService } from './notifications/index.js';
import { appLink } from './notifications/links.js';
import { buildSchedulePushes } from './schedule-diff.js';
import { settleWithLimit } from './concurrency.js';
import { crewDeltaRoom } from './presence.js';

const EVENT_VERSION = 1;
/** Schedule alerts in flight at once. Each send makes several short DB queries, so this stays at PG_POOL_MAX (20): 24 left pool waiters in measurement. */
const SCHEDULE_PUSH_CONCURRENCY = 20;
/** A pick change sends at most one silent sync per festival per window (per process). */
export const SILENT_SYNC_COALESCE_MS = 60_000;

/** The slice of the Socket.IO `Server` the emitter uses; tests pass a fake. */
interface EmitterBroadcast {
  emit(event: string, payload: unknown): unknown;
  except(room: string | string[]): EmitterBroadcast;
}
interface EmitterIo {
  emit(event: string, payload: unknown): unknown;
  to(room: string | string[]): EmitterBroadcast;
  in(room: string): { fetchSockets(): Promise<{ data: unknown }[]> };
}

/** The store methods the emitter calls; every use is guarded, so a partial store is valid. */
export interface EmitterStores {
  crews?: {
    listByUserAndFestival(userId: string, festivalId: string): Promise<{ id: string }[]>;
    getMembersForCrews(crewIds: string[]): Promise<Map<string, { userId: string }[]>>;
  };
  topicSubscriptions?: {
    getUnsubscribedUsers?(festivalId: string, topic: string): Promise<Iterable<string> | null | undefined>;
  };
}

type NotificationService = ReturnType<typeof createNotificationService>;

interface EmitterDeps {
  io: EmitterIo;
  log: ReturnType<typeof createLogger>;
  /** Optional in practice: tests and partial boots omit it, and every use is guarded. */
  notificationService?: Partial<NotificationService> | null;
  buildAvatarUrl: (user: unknown) => string | null;
  stores?: EmitterStores;
  config: AppConfig;
}

export interface EmitterProfile {
  id: string;
  festivalId: string;
  userId?: string;
  name: string;
  picks?: Record<string, unknown> | null;
  notes?: Record<string, string> | null;
  updatedAt?: string;
}

export { crewDeltaRoom };

/** Past this many changed sets in one crew flush the full map is smaller than the delta, so the batch goes full. */
const MAX_DELTA_IDS = 50;

/** The pick change one write made: sets to add or re-prioritise, and sets to drop. */
export interface PickChange {
  set: Record<string, unknown>;
  remove: string[];
}

/** A crew flush's pick change, merged across the coalescing window. `prevUpdatedAt` is the version before its first write. */
interface PickDelta {
  set: Record<string, unknown>;
  remove: Set<string>;
  prevUpdatedAt?: string;
}

/** One coalesced `profile:updated`, held until its timer fires. */
interface ProfileBatch {
  festivalId: string;
  profileId: string;
  userId?: string;
  name: string;
  avatarUrl: string | null;
  picks: Record<string, unknown>;
  /** Set when a note changed. Private: only the author's own user room gets it (_flushProfileBatch), never a crew. */
  notes?: Record<string, string>;
  interestsChanged: boolean;
  updatedAt: string;
  _batchedAt: number;
  /** Crew path only. null: send the full map to everyone (whole-map write, no pick info, or overflow). */
  delta: PickDelta | null;
}

/** Fold a later change into the pending one, as if both had been one write. */
function mergePickDelta(pending: PickDelta | null, next: PickDelta | null): PickDelta | null {
  if (!pending || !next) return null;
  const set = { ...pending.set };
  const remove = new Set(pending.remove);
  for (const id of next.remove) { delete set[id]; remove.add(id); }
  for (const [id, priority] of Object.entries(next.set)) { set[id] = priority; remove.delete(id); }
  if (Object.keys(set).length + remove.size > MAX_DELTA_IDS) return null;
  return { set, remove, prevUpdatedAt: pending.prevUpdatedAt };
}

export function createSocketEmitter({ io, log, notificationService, buildAvatarUrl, stores, config }: EmitterDeps) {

  // Crew pick push digest — one push per author per festival per window.
  // shortcut: digest timers are per process, so with N PM2 instances a busy picker can trigger up to N pushes per window; move the dedupe to Redis if users report doubles.
  const CREW_PUSH_DIGEST_MS = 5 * 60 * 1000;
  const _crewPushTimers = new Map<string, NodeJS.Timeout>();
  const _crewPushPending = new Map<string, { name: string }>();

  async function _sendCrewPickPush(festivalId: string, userId: string, profileId: string, name: string) {
    if (!stores?.crews || typeof notificationService?.send !== 'function') return;
    const crews = await stores.crews.listByUserAndFestival(userId, festivalId);
    if (!crews?.length) return;
    const membersByCrew = await stores.crews.getMembersForCrews(crews.map((c: { id: string }) => c.id));
    const muted = new Set(
      (await stores.topicSubscriptions?.getUnsubscribedUsers?.(festivalId, 'crew')) || [],
    );
    const recipients = new Set<string>();
    for (const members of membersByCrew.values()) {
      for (const m of members) {
        if (m.userId !== userId && !muted.has(m.userId)) recipients.add(m.userId);
      }
    }
    await Promise.all([...recipients].map((uid) =>
      notificationService.send!({
        userId: uid,
        actorId: userId,
        type: 'crew_update',
        title: 'Crew update',
        body: `${name} updated their picks.`,
        data: { festivalId, profileId, deepLink: appLink(config, '/compare') },
        threadId: `crew-${festivalId}`,
      }).catch((err: Error) => log.warn('crew push failed', { error: err.message })),
    ));
  }

  function queueCrewPickPush(profile: EmitterProfile) {
    if (_shuttingDown || !notificationService) return;
    const key = `${profile.festivalId}:${profile.userId}`;
    const pending = _crewPushPending.get(key);
    if (pending) {
      pending.name = profile.name;
      return;
    }
    _crewPushPending.set(key, { name: profile.name });
    const timer = setTimeout(() => {
      const latest = _crewPushPending.get(key);
      _crewPushTimers.delete(key);
      _crewPushPending.delete(key);
      if (!latest) return;
      _sendCrewPickPush(profile.festivalId, profile.userId!, profile.id, latest.name)
        .catch((err: Error) => log.warn('crew push failed', { error: err.message }));
    }, CREW_PUSH_DIGEST_MS);
    timer.unref?.();
    _crewPushTimers.set(key, timer);
  }

  // One trailing silent sync per festival per window; later pick changes inside the window ride along.
  // No excludeUserIds: with several authors in one window, excluding one of them is wrong.
  const _silentSyncTimers = new Map<string, NodeJS.Timeout>();

  function queueSilentSync(festivalId: string) {
    if (_shuttingDown || typeof notificationService?.sendSilentSync !== 'function' || _silentSyncTimers.has(festivalId)) return;
    const timer = setTimeout(() => {
      _silentSyncTimers.delete(festivalId);
      notificationService!.sendSilentSync!({ festivalId, syncType: 'profiles' })
        .catch((err: Error) => log.warn('silent sync push failed', { error: err.message }));
    }, SILENT_SYNC_COALESCE_MS);
    timer.unref?.();
    _silentSyncTimers.set(festivalId, timer);
  }

  // Profile update batching. Two paths, because the clients treat the two audiences differently:
  // - The author's devices (user room) get ONE echo after the changes go quiet for 200ms (trailing debounce,
  //   reset on each change). The client replaces its picks with the payload and the offline queue replays
  //   writes one after another, so an early echo would revert picks that are still queued or in flight.
  // - Crew rooms get the first change at once and later changes once per 200ms window (leading + trailing),
  //   so a crew mate sees a pick without waiting out the debounce.
  const _profileBatchTimers = new Map<string, NodeJS.Timeout>();
  const _profileBatchPayloads = new Map<string, ProfileBatch>();
  const _crewWindowTimers = new Map<string, NodeJS.Timeout>();
  const _crewPendingPayloads = new Map<string, ProfileBatch>();
  const _crewEmitsInFlight = new Set<Promise<void>>();
  const BATCH_WINDOW_MS = 200;
  const MAX_BATCH_ENTRIES = 1000; // Safety cap on batch map size (#58)
  let _shuttingDown = false;

  // Goes to crews too, so it never holds the notes.
  function _profileBody(payload: ProfileBatch) {
    return {
      _v: EVENT_VERSION,
      festivalId: payload.festivalId,
      profileId: payload.profileId,
      name: payload.name,
      avatarUrl: payload.avatarUrl,
      picks: payload.picks,
      updatedAt: payload.updatedAt,
    };
  }

  // Marks are private to their owner. Only the author's devices learn that they changed: a crew mate
  // cannot read them, so the flag would only force a reload and tell the crew someone marked an act.
  // The user room keeps the offline queue's post-drain re-sync working for a crewless author.
  function _flushProfileBatch(key: string) {
    _profileBatchTimers.delete(key);
    const payload = _profileBatchPayloads.get(key);
    _profileBatchPayloads.delete(key);
    if (!payload?.userId) return;
    io.to('user:' + payload.userId).emit('profile:updated', {
      ..._profileBody(payload),
      ...(payload.notes && { notes: payload.notes }),
      interestsChanged: payload.interestsChanged,
    });
  }

  // Picks reach crews on this festival, never the whole festival room: other attendees see anonymous
  // counts on their next GET /profiles/:festivalId. The author's sockets sit in their active crew room too,
  // so they are excluded: their echo comes from the user room, after the debounce.
  // shortcut: a socket sits in one crew room (its active crew), so a crew mate
  // viewing a different shared crew catches up on reload.
  async function _emitToCrews(payload: ProfileBatch) {
    if (!payload.userId || !stores?.crews) return;
    const crews = await stores.crews.listByUserAndFestival(payload.userId, payload.festivalId).catch((err: Error) => {
      log.warn('profile:updated crew lookup failed', { error: err.message });
      return [];
    });
    if (!crews?.length) return;
    const crewRooms = crews.map((c: { id: string }) => 'crew:' + c.id);
    const author = 'user:' + payload.userId;
    const body = { ..._profileBody(payload), interestsChanged: false };
    const { delta } = payload;
    if (!delta) {
      io.to(crewRooms).except(author).emit('profile:updated', body);
      return;
    }
    // Sockets that joined with profileDelta sit in crew-delta:<id> as well as crew:<id>: they get the delta
    // below and must not get the full map too. Shipped builds never join it, so their frame stays the full map.
    const deltaRooms = crews.map((c: { id: string }) => crewDeltaRoom(c.id));
    io.to(crewRooms).except([author, ...deltaRooms]).emit('profile:updated', body);
    const { picks, ...rest } = body;
    io.to(deltaRooms).except(author).emit('profile:updated', {
      ...rest,
      picksDelta: { set: delta.set, remove: [...delta.remove] },
      prevUpdatedAt: delta.prevUpdatedAt,
      picksCount: Object.keys(picks).length,
    });
  }

  // Emits are tracked so flushAll can wait for one whose crew lookup is still running.
  function _flushCrewBatch(key: string): Promise<void> {
    const payload = _crewPendingPayloads.get(key);
    _crewPendingPayloads.delete(key);
    if (!payload) return Promise.resolve();
    const emit = _emitToCrews(payload);
    _crewEmitsInFlight.add(emit);
    const done = () => { _crewEmitsInFlight.delete(emit); };
    emit.then(done, done);
    return emit;
  }

  function _flushCrewBatchDetached(key: string) {
    _flushCrewBatch(key).catch((err: Error) => log.warn('profile:updated emit failed', { error: err.message }));
  }

  function _openCrewWindow(key: string) {
    if (_shuttingDown) return;
    _crewWindowTimers.set(key, setTimeout(() => {
      _crewWindowTimers.delete(key);
      if (!_crewPendingPayloads.has(key)) return;
      _openCrewWindow(key);
      _flushCrewBatchDetached(key);
    }, BATCH_WINDOW_MS));
  }

  // Only the joiner's own devices and their crew mates learn of a new profile, never the whole festival room.
  async function profileCreated({ festivalId, profile, user }: { festivalId: string; profile: { id: string; name: string; userId: string }; user: unknown }) {
    const crews = stores?.crews
      ? await stores.crews.listByUserAndFestival(profile.userId, festivalId).catch((err: Error) => {
        log.warn('profile:created crew lookup failed', { error: err.message });
        return [];
      })
      : [];
    io.to(['user:' + profile.userId, ...(crews || []).map((c: { id: string }) => 'crew:' + c.id)]).emit('profile:created', {
      _v: EVENT_VERSION,
      festivalId,
      profile: {
        id: profile.id,
        name: profile.name,
        avatarUrl: buildAvatarUrl(user),
      },
    });
  }

  /**
   * `pickChange` opts the write into crew deltas: pass what this write changed (empty when it touched no
   * picks). `prevUpdatedAt` is the profile version before the write. Leave `pickChange` out for a
   * whole-map write, where the full map goes to everyone.
   */
  function profileUpdated({ profile, user, changedFields = {}, pickChange, prevUpdatedAt }: { profile: EmitterProfile; user: unknown; changedFields?: { interests?: boolean; picks?: boolean; notes?: boolean }; pickChange?: PickChange; prevUpdatedAt?: string }) {
    const key = `${profile.festivalId}:${profile.id}`;

    // Safety cap on batch map size (#58) — evict oldest if at capacity
    if (_profileBatchPayloads.size >= MAX_BATCH_ENTRIES) {
      const oldest = _profileBatchPayloads.keys().next().value;
      if (oldest) {
        clearTimeout(_profileBatchTimers.get(oldest));
        _flushProfileBatch(oldest);
      }
    }

    const payload: ProfileBatch = {
      festivalId: profile.festivalId,
      profileId: profile.id,
      userId: profile.userId,
      name: profile.name,
      avatarUrl: buildAvatarUrl(user),
      picks: profile.picks || {},
      // Rapid writes merge into one broadcast, so a later pick write must not hide an earlier note or interest change.
      notes: changedFields.notes ? (profile.notes ?? {}) : _profileBatchPayloads.get(key)?.notes,
      interestsChanged: changedFields.interests === true || _profileBatchPayloads.get(key)?.interestsChanged === true,
      updatedAt: profile.updatedAt || new Date().toISOString(),
      _batchedAt: Date.now(),
      delta: pickChange ? { set: { ...pickChange.set }, remove: new Set(pickChange.remove), prevUpdatedAt } : null,
    };

    // Author's devices: reset the debounce (skip if shutting down — flushAll handles pending batches)
    _profileBatchPayloads.set(key, payload);
    clearTimeout(_profileBatchTimers.get(key));
    if (!_shuttingDown) {
      _profileBatchTimers.set(key, setTimeout(() => _flushProfileBatch(key), BATCH_WINDOW_MS));
    }

    // Crews: window open means the trailing flush sends this payload. Otherwise lead now and open the window.
    const pending = _crewPendingPayloads.get(key);
    _crewPendingPayloads.set(key, pending ? { ...payload, delta: mergePickDelta(pending.delta, payload.delta) } : payload);
    if (!_crewWindowTimers.has(key) && !_shuttingDown) {
      _flushCrewBatchDetached(key);
      _openCrewWindow(key);
    }

    // Push notification for pick changes to offline crew
    if (changedFields.picks) {
      queueCrewPickPush(profile);

      // #30: Silent push for background data sync (no visible notification, so it needs a provider)
      if (notificationService?.isConfigured) queueSilentSync(profile.festivalId);
    }
  }

  function profileDeleted({ festivalId, profileId }: { festivalId: string; profileId: string }) {
    // Cancel any pending batch for this profile
    const key = `${festivalId}:${profileId}`;
    clearTimeout(_profileBatchTimers.get(key));
    _profileBatchTimers.delete(key);
    _profileBatchPayloads.delete(key);
    clearTimeout(_crewWindowTimers.get(key));
    _crewWindowTimers.delete(key);
    _crewPendingPayloads.delete(key);
    io.to(festivalId).emit('profile:deleted', { _v: EVENT_VERSION, festivalId, profileId });
  }

  function festivalCreated({ id, name }: { id?: string; name: string }) {
    io.emit('festival:created', { _v: EVENT_VERSION, id, name });
  }

  // The first festival edit syncs at once. Edits inside the window after it ride on one trailing sync, so a burst
  // of saves (a lineup import, an admin editing sets) sends one silent push per window, not one per save.
  const _festivalSyncWindows = new Map<string, { timer: NodeJS.Timeout; pending: boolean }>();

  function sendFestivalSync(festivalId: string) {
    notificationService!.sendSilentSync!({ festivalId, syncType: 'festival' })
      .catch((err: Error) => log.warn('silent sync push failed', { error: err.message }));
    const timer = setTimeout(() => {
      const window = _festivalSyncWindows.get(festivalId);
      if (!window?.pending || _shuttingDown) {
        _festivalSyncWindows.delete(festivalId);
        return;
      }
      sendFestivalSync(festivalId);
    }, SILENT_SYNC_COALESCE_MS);
    timer.unref?.();
    _festivalSyncWindows.set(festivalId, { timer, pending: false });
  }

  function festivalUpdated({ festival }: { festival: { id: string; name?: string } }) {
    io.emit('festival:updated', { _v: EVENT_VERSION, id: festival.id });

    // No visible push here: scheduleChanged alerts only the people whose picks moved.
    if (notificationService?.isConfigured && typeof notificationService.sendSilentSync === 'function') {
      // #30: Silent push for background data sync
      const window = _festivalSyncWindows.get(festival.id);
      if (window) window.pending = true;
      else sendFestivalSync(festival.id);
    }
  }

  /**
   * One alert per person who picked a set that moved or left the lineup, and one per person whose open
   * mark is on an act that was cancelled (`interestedByEntry`). Never throws. `ok` is false when the lookup failed or
   * every push failed (a provider outage), so a caller that must not lose the alert can hold it again.
   */
  async function scheduleChanged({ festival, changes, pickersBySet, interestedByEntry }: {
    festival: { id: string; name: string };
    changes: Parameters<typeof buildSchedulePushes>[1];
    pickersBySet: Parameters<typeof buildSchedulePushes>[2];
    interestedByEntry?: Parameters<typeof buildSchedulePushes>[3];
  }): Promise<{ ok: boolean }> {
    if (typeof notificationService?.send !== 'function') return { ok: true };
    try {
      let sent = 0;
      let failed = 0;
      const muted = new Set<string>(
        (await stores?.topicSubscriptions?.getUnsubscribedUsers?.(festival.id, 'schedule')) || [],
      );
      const messages = buildSchedulePushes(festival.name, changes, pickersBySet, interestedByEntry).filter((m) => !muted.has(m.userId));
      const results = await settleWithLimit(messages, SCHEDULE_PUSH_CONCURRENCY, ({ userId, title, body, setId }) =>
        notificationService.send!({
          userId,
          type: 'schedule_change',
          title,
          body,
          data: {
            festivalId: festival.id,
            ...(setId ? { setId } : {}),
            deepLink: appLink(config, setId ? `/set/${setId}` : '/picks'),
          },
          // One thread per set: APNs collapses pushes that share a thread, so one festival-wide thread dropped all but the last change.
          threadId: setId ? `schedule-${setId}` : `schedule-${festival.id}`,
        }),
      );
      for (const result of results) {
        if (result.status === 'rejected') {
          failed++;
          log.warn('schedule push failed', { festivalId: festival.id, error: result.reason?.message });
        } else sent++;
      }
      return { ok: failed === 0 || sent > 0 };
    } catch (err) {
      log.warn('schedule push failed', { festivalId: festival?.id, error: (err as Error).message });
      return { ok: false };
    }
  }

  function festivalDeleted({ id }: { id: string }) {
    io.emit('festival:deleted', { _v: EVENT_VERSION, id });
  }



  // Flush all pending batches (useful for graceful shutdown)
  // Resolves once every flushed batch has finished its crew lookup and emit.
  async function flushAll() {
    _shuttingDown = true;
    const pending: Promise<void>[] = [];
    for (const timer of _profileBatchTimers.values()) clearTimeout(timer);
    for (const timer of _crewWindowTimers.values()) clearTimeout(timer);
    _crewWindowTimers.clear();
    for (const key of [..._profileBatchPayloads.keys()]) _flushProfileBatch(key);
    for (const key of [..._crewPendingPayloads.keys()]) pending.push(_flushCrewBatch(key));
    pending.push(..._crewEmitsInFlight);
    for (const timer of _crewPushTimers.values()) clearTimeout(timer);
    _crewPushTimers.clear();
    _crewPushPending.clear();
    for (const timer of _silentSyncTimers.values()) clearTimeout(timer);
    _silentSyncTimers.clear();
    for (const { timer } of _festivalSyncWindows.values()) clearTimeout(timer);
    _festivalSyncWindows.clear();
    for (const r of await Promise.allSettled(pending)) {
      if (r.status === 'rejected') log.warn('profile:updated flush on shutdown failed', { error: r.reason?.message });
    }
  }

  function crewExpenseAdded({ crewId, expense }: { crewId: string; expense: Record<string, unknown> }) {
    io.to('crew:' + crewId).emit('crew:expense-added', { _v: EVENT_VERSION, crewId, expense });
  }
  function crewExpenseDeleted({ crewId, expenseId }: { crewId: string; expenseId: string }) {
    io.to('crew:' + crewId).emit('crew:expense-deleted', { _v: EVENT_VERSION, crewId, expenseId });
  }
  // An expense was edited, a payment confirmed or disputed, or the currency changed.
  function crewExpenseUpdated({ crewId, expense }: { crewId: string; expense?: Record<string, unknown> }) {
    io.to('crew:' + crewId).emit('crew:expense-updated', { _v: EVENT_VERSION, crewId, expense });
  }
  function crewActivityLogged({ crewId, item, exceptUserIds }: { crewId: string; item: Record<string, unknown>; exceptUserIds?: string[] }) {
    crewRoom(crewId, exceptUserIds).emit('crew:activity', { _v: EVENT_VERSION, crewId, item });
  }

  /** The crew room minus the sockets of `exceptUserIds` (each socket also sits in its `user:<id>` room). */
  function crewRoom(crewId: string, exceptUserIds: string[] = []) {
    const room = io.to('crew:' + crewId);
    return exceptUserIds.length ? room.except(exceptUserIds.map((id) => 'user:' + id)) : room;
  }

  // Generic fan-out for events whose payload the caller already shaped; payloads go out unchanged (no _v added).
  // `exceptUserIds` leaves out members who must not get it, such as the members a sharer blocked.
  function toCrew(crewId: string, event: string, payload: unknown, exceptUserIds?: string[]) {
    crewRoom(crewId, exceptUserIds).emit(event, payload);
  }

  /** A block or unblock changed who this user's live location skips: drop the list cached on their sockets. */
  async function clearBlockCache(userId: string) {
    for (const s of await io.in('user:' + userId).fetchSockets()) delete (s.data as { blockedRooms?: string[] }).blockedRooms;
  }
  function toRoom(room: string | string[], event: string, payload: unknown) {
    io.to(room).emit(event, payload);
  }
  function broadcast(event: string, payload: unknown) {
    io.emit(event, payload);
  }

  return {
    EVENT_VERSION,
    toCrew,
    clearBlockCache,
    toRoom,
    broadcast,
    profileCreated,
    profileUpdated,
    profileDeleted,
    festivalCreated,
    festivalUpdated,
    scheduleChanged,
    festivalDeleted,
    flushAll,
    crewExpenseAdded,
    crewExpenseDeleted,
    crewExpenseUpdated,
    crewActivityLogged,
  };
}

/** The emitter object routes receive on `deps.emitter` (see RouteDeps). */
export type SocketEmitter = ReturnType<typeof createSocketEmitter>;
