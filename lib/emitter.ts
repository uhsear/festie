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
 * - Profile update batching (leading emit, 200ms trailing window) to prevent broadcast storms
 * - Deep link payloads in push notifications for mobile app navigation
 */

import type { createLogger } from './logger.js';
import type { AppConfig } from './config.js';
import type { createNotificationService } from './notifications/index.js';
import { appLink } from './notifications/links.js';
import { buildSchedulePushes } from './schedule-diff.js';

const EVENT_VERSION = 1;
const SCHEDULE_PUSH_CHUNK = 20;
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
  updatedAt?: string;
}

/** One coalesced `profile:updated`, held until the window timer fires. */
interface ProfileBatch {
  festivalId: string;
  profileId: string;
  userId?: string;
  name: string;
  avatarUrl: string | null;
  picks: Record<string, unknown>;
  interestsChanged: boolean;
  updatedAt: string;
  _batchedAt: number;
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

  // Profile update batching. The first change for a profile broadcasts at once and opens a window; changes
  // inside the window merge into one pending payload that flushes when the window closes (and reopens it),
  // so a profile broadcasts at most once per window and the last state always goes out.
  const _profileBatchTimers = new Map<string, NodeJS.Timeout>();
  const _profileBatchPayloads = new Map<string, ProfileBatch>();
  const _profileEmitsInFlight = new Set<Promise<void>>();
  const BATCH_WINDOW_MS = 200;
  const MAX_BATCH_ENTRIES = 1000; // Safety cap on batch map size (#58)
  let _shuttingDown = false;

  // Emits are tracked so flushAll can wait for one whose crew lookup is still running.
  function _emitBatch(payload: ProfileBatch): Promise<void> {
    const emit = _emitToAuthorCrews(payload);
    _profileEmitsInFlight.add(emit);
    const done = () => { _profileEmitsInFlight.delete(emit); };
    emit.then(done, done);
    return emit;
  }

  function _flushProfileBatch(key: string): Promise<void> {
    const payload = _profileBatchPayloads.get(key);
    _profileBatchPayloads.delete(key);
    if (!payload) return Promise.resolve();
    return _emitBatch(payload);
  }

  function _flushProfileBatchDetached(key: string) {
    _flushProfileBatch(key).catch((err: Error) => log.warn('profile:updated emit failed', { error: err.message }));
  }

  function _openProfileWindow(key: string) {
    if (_shuttingDown) return;
    _profileBatchTimers.set(key, setTimeout(() => {
      _profileBatchTimers.delete(key);
      if (!_profileBatchPayloads.has(key)) return;
      _openProfileWindow(key);
      _flushProfileBatchDetached(key);
    }, BATCH_WINDOW_MS));
  }

  // Picks reach only the author's own devices (user room) and crews on this
  // festival, never the whole festival room: other attendees see anonymous
  // counts on their next GET /profiles/:festivalId. The user room keeps the
  // offline queue's post-drain re-sync working for a crewless author.
  // shortcut: a socket sits in one crew room (its active crew), so a crew mate
  // viewing a different shared crew catches up on reload.
  async function _emitToAuthorCrews(payload: ProfileBatch) {
    if (!payload.userId) return;
    // A failed crew lookup still re-syncs the author's own devices.
    const crews = stores?.crews
      ? await stores.crews.listByUserAndFestival(payload.userId, payload.festivalId).catch((err: Error) => {
        log.warn('profile:updated crew lookup failed', { error: err.message });
        return [];
      })
      : [];
    const userRoom = 'user:' + payload.userId;
    const crewRooms = (crews || []).map((c: { id: string }) => 'crew:' + c.id);
    const body = {
      _v: EVENT_VERSION,
      festivalId: payload.festivalId,
      profileId: payload.profileId,
      name: payload.name,
      avatarUrl: payload.avatarUrl,
      picks: payload.picks,
      updatedAt: payload.updatedAt,
    };
    // Marks are private to their owner. Only the author's devices learn that they changed: a crew mate
    // cannot read them, so the flag would only force a reload and tell the crew someone marked an act.
    if (payload.interestsChanged !== true) {
      io.to([userRoom, ...crewRooms]).emit('profile:updated', { ...body, interestsChanged: false });
      return;
    }
    io.to(userRoom).emit('profile:updated', { ...body, interestsChanged: true });
    if (crewRooms.length > 0) io.to(crewRooms).emit('profile:updated', { ...body, interestsChanged: false });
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

  function profileUpdated({ profile, user, changedFields = {} }: { profile: EmitterProfile; user: unknown; changedFields?: { interests?: boolean; picks?: boolean } }) {
    const key = `${profile.festivalId}:${profile.id}`;

    // Safety cap on batch map size (#58) — evict oldest if at capacity
    if (_profileBatchPayloads.size >= MAX_BATCH_ENTRIES) {
      const oldest = _profileBatchPayloads.keys().next().value;
      if (oldest) {
        if (_profileBatchTimers.has(oldest)) {
          clearTimeout(_profileBatchTimers.get(oldest));
          _profileBatchTimers.delete(oldest);
        }
        _flushProfileBatchDetached(oldest);
      }
    }

    // Merge into the pending payload (only changes inside an open window are pending)
    const payload: ProfileBatch = {
      festivalId: profile.festivalId,
      profileId: profile.id,
      userId: profile.userId,
      name: profile.name,
      avatarUrl: buildAvatarUrl(user),
      picks: profile.picks || {},
      // Rapid writes merge into one broadcast, so a later pick write must not hide an earlier interest change.
      interestsChanged: changedFields.interests === true || _profileBatchPayloads.get(key)?.interestsChanged === true,
      updatedAt: profile.updatedAt || new Date().toISOString(),
      _batchedAt: Date.now(),
    };
    _profileBatchPayloads.set(key, payload);

    // Window open: the trailing flush sends this payload. Otherwise lead now and open the window.
    // While shutting down nothing is scheduled: flushAll has already taken the pending batches.
    if (!_profileBatchTimers.has(key) && !_shuttingDown) {
      _flushProfileBatchDetached(key);
      _openProfileWindow(key);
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
    if (_profileBatchTimers.has(key)) {
      clearTimeout(_profileBatchTimers.get(key));
      _profileBatchTimers.delete(key);
      _profileBatchPayloads.delete(key);
    }
    io.to(festivalId).emit('profile:deleted', { _v: EVENT_VERSION, festivalId, profileId });
  }

  function festivalCreated({ id, name }: { id?: string; name: string }) {
    io.emit('festival:created', { _v: EVENT_VERSION, id, name });
  }

  function festivalUpdated({ festival }: { festival: { id: string; name?: string } }) {
    io.emit('festival:updated', { _v: EVENT_VERSION, id: festival.id });

    // No visible push here: scheduleChanged alerts only the people whose picks moved.
    if (notificationService?.isConfigured && typeof notificationService.sendSilentSync === 'function') {
      // #30: Silent push for background data sync
      notificationService.sendSilentSync({
        festivalId: festival.id,
        syncType: 'festival',
      }).catch((err: Error) => log.warn('silent sync push failed', { error: err.message }));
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
      for (let i = 0; i < messages.length; i += SCHEDULE_PUSH_CHUNK) {
        const results = await Promise.allSettled(
          messages.slice(i, i + SCHEDULE_PUSH_CHUNK).map(({ userId, title, body, setId }) =>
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
          ),
        );
        for (const result of results) {
          if (result.status === 'rejected') {
            failed++;
            log.warn('schedule push failed', { festivalId: festival.id, error: result.reason?.message });
          } else sent++;
        }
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
    _profileBatchTimers.clear();
    for (const key of [..._profileBatchPayloads.keys()]) pending.push(_flushProfileBatch(key));
    pending.push(..._profileEmitsInFlight);
    for (const timer of _crewPushTimers.values()) clearTimeout(timer);
    _crewPushTimers.clear();
    _crewPushPending.clear();
    for (const timer of _silentSyncTimers.values()) clearTimeout(timer);
    _silentSyncTimers.clear();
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
