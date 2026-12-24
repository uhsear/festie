// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Crew notifier. Three paths, all best-effort (nothing here throws into a route):
 *   queue()   grouped: buffered per crew, one push per recipient per flush.
 *   now()     instant meeting-point push, type `crew_meeting_point`: to the given
 *             userIds that are still members, else to every member; never the actor.
 *   toUsers() instant, to named users (removed member, deleted crew, poll reminder,
 *             "Looking for you" with type `crew_nudge`).
 * A push caused by a member skips recipients who blocked that member (send() checks actorId).
 * A queued item also skips recipients who blocked its authorId.
 * Title is the crew name. queue() and toUsers() send type `crew_update` unless
 * toUsers() is given a type. Quiet hours and the opt-out are enforced again by
 * notificationService.send.
 */

import { appLink } from './links.js';
import type { createSendService } from './send.js';
import type { createStores } from '../db/index.js';

const MAX_BUFFERED = 20;
const NOW_DEDUPE_MS = 2 * 60 * 1000;

type Stores = ReturnType<typeof createStores>;
type PushMessage = Parameters<ReturnType<typeof createSendService>['send']>[0];
type Kind = 'member' | 'poll' | 'meeting-point';
interface QueueItem {
  crewId: string;
  actorId: string | null;
  /** Who wrote the text, when that may differ from actorId. Used for the block check only: the author still gets the item. */
  authorId?: string;
  kind: 'member' | 'poll';
  text: string;
}

const PREF_KEYS: Record<Kind, string[]> = {
  member: ['crewUpdates'],
  poll: ['crewUpdates'],
  'meeting-point': ['crewMeetingPoints'],
};

// Only the methods used here, so renaming one in a store fails the type check instead of blocking nobody.
interface CrewNotifierDeps {
  stores: {
    crews: Pick<Stores['crews'], 'getById' | 'getMembers'>;
    notificationPrefs?: Partial<Pick<Stores['notificationPrefs'], 'get' | 'getMany'>>;
    moderation?: Partial<Pick<Stores['moderation'], 'blockedIds' | 'blockedIdsByBlockers'>>;
    pool?: { query(sql: string, params: unknown[]): Promise<{ rows: { time_zone?: string | null }[] }> };
  };
  notificationService?: { isConfigured?: boolean; send(message: PushMessage): Promise<unknown> } | null;
  log?: { warn?(message: string, meta?: Record<string, unknown>): void };
  config?: { PUBLIC_ORIGIN?: string };
  windowMs?: number;
  minGapMs?: number;
}

export function createCrewNotifier({ stores, notificationService, log, config, windowMs = 180_000, minGapMs = 300_000 }: CrewNotifierDeps) {
  // shortcut: in-memory buffer, lost on a hard restart; move to a BullMQ delayed job if festie runs more than one instance.
  const pending = new Map<string, { items: QueueItem[]; timer: any }>();
  const lastFlushAt = new Map<string, number>();
  const lastNowAt = new Map<string, number>();

  // Not gated on isConfigured: send() writes the inbox row even with no push provider.
  const enabled = () => !!notificationService;
  const warn = (msg: string, err: any, extra: object = {}) => log?.warn?.(msg, { error: err?.message, ...extra });
  // Web push only opens links on the public origin, so use the same absolute form as every other sender.
  const dataFor = (crewId: string) => ({ crewId, deepLink: appLink(config, '/crew') });

  const prefsAllow = (prefs: any, kind: Kind) => !prefs || PREF_KEYS[kind].every((k) => prefs[k] !== false && prefs[k] !== 0);

  /** Prefs per member in one read. A failed read returns none, so every member counts as allowing; send() checks the opt-out again. */
  async function prefsFor(userIds: string[]): Promise<Map<string, any>> {
    try {
      if (stores.notificationPrefs?.getMany) return await stores.notificationPrefs.getMany(userIds);
      return new Map(await Promise.all(userIds.map(async (userId) => [userId, await stores.notificationPrefs?.get?.(userId)] as const)));
    } catch {
      return new Map();
    }
  }

  /** Who each member blocked, in one read. A failed read blocks nobody, so a lookup hiccup never drops a digest. */
  async function blockedByMembers(userIds: string[]): Promise<Map<string, Set<string>>> {
    try {
      if (stores.moderation?.blockedIdsByBlockers) return await stores.moderation.blockedIdsByBlockers(userIds);
      const lists = await Promise.all(userIds.map(async (userId) => [userId, new Set<string>((await stores.moderation?.blockedIds?.(userId)) ?? [])] as const));
      return new Map(lists);
    } catch (err: any) {
      warn('crew digest block lookup failed', err);
      return new Map();
    }
  }

  async function sendAll(userIds: string[], build: (userId: string) => PushMessage) {
    // Every caller has passed enabled(), so the service is set.
    const results = await Promise.allSettled(userIds.map((userId) => notificationService!.send(build(userId))));
    results.forEach((r, i) => {
      if (r.status === 'rejected') warn('crew push failed', r.reason, { userId: userIds[i] });
    });
  }

  function digestBody(texts: string[]) {
    const head = texts.slice(0, 2).join(' · ');
    return texts.length > 2 ? `${head} · +${texts.length - 2} more` : head;
  }

  async function flushCrew(crewId: string) {
    const entry = pending.get(crewId);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(crewId);
    lastFlushAt.set(crewId, Date.now());
    try {
      const crew = await stores.crews.getById(crewId);
      if (!crew) return;
      const members = await stores.crews.getMembers(crewId);
      const textsByUser = new Map<string, string[]>();
      const memberIds = members.map((m: { userId: string }) => m.userId);
      const [blockedByMember, prefsByMember] = await Promise.all([blockedByMembers(memberIds), prefsFor(memberIds)]);
      for (const m of members) {
        const texts: string[] = [];
        // A digest mixes actors, so send() cannot filter it: drop the items from members this one blocked.
        const blocked = blockedByMember.get(m.userId);
        const prefs = prefsByMember.get(m.userId);
        for (const item of entry.items) {
          if (item.actorId === m.userId || (item.actorId && blocked?.has(item.actorId))) continue;
          if (item.authorId && blocked?.has(item.authorId)) continue;
          if (prefsAllow(prefs, item.kind)) texts.push(item.text);
        }
        if (texts.length) textsByUser.set(m.userId, texts);
      }
      await sendAll([...textsByUser.keys()], (userId) => ({
        userId,
        type: 'crew_update',
        title: crew.name,
        body: digestBody(textsByUser.get(userId)!),
        data: dataFor(crewId),
        threadId: `crew-${crewId}`,
      }));
    } catch (err: any) {
      warn('crew digest flush failed', err, { crewId });
    }
  }

  function queue(item: QueueItem) {
    if (!enabled()) return;
    try {
      let entry = pending.get(item.crewId);
      if (!entry) {
        entry = { items: [], timer: null };
        pending.set(item.crewId, entry);
      }
      entry.items.push(item);
      if (entry.items.length > MAX_BUFFERED) entry.items.shift();
      if (entry.timer) return;
      const gapWait = (lastFlushAt.get(item.crewId) ?? -Infinity) + minGapMs - Date.now();
      entry.timer = setTimeout(() => void flushCrew(item.crewId), Math.max(windowMs, gapWait));
      entry.timer.unref?.();
    } catch (err: any) {
      warn('crew queue failed', err, { crewId: item.crewId });
    }
  }

  async function meetingTime(crewId: string, meetAt: string) {
    try {
      const { rows } = await stores.pool!.query(
        'SELECT f.time_zone FROM crews c JOIN festivals f ON f.id = c.festival_id WHERE c.id = $1',
        [crewId],
      );
      const timeZone = rows[0]?.time_zone;
      if (!timeZone) return null;
      return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(meetAt));
    } catch (err: any) {
      if (!(err instanceof RangeError)) warn('meeting time lookup failed', err, { crewId });
      return null;
    }
  }

  async function now(item: {
    crewId: string;
    actorId: string | null;
    kind: 'meeting-point';
    text: string;
    key: string;
    meetAt?: string | null;
    userIds?: string[];
  }) {
    if (!enabled()) return;
    try {
      const prev = lastNowAt.get(item.key);
      if (prev !== undefined && Date.now() - prev < NOW_DEDUPE_MS) return;
      lastNowAt.set(item.key, Date.now());
      const crew = await stores.crews.getById(item.crewId);
      if (!crew) return;
      // A "moved X to" text ends in " to" and takes the time bare; "set a meeting point: X" takes " at <time>".
      const moved = item.text.endsWith(' to');
      const time = item.meetAt ? await meetingTime(item.crewId, item.meetAt) : null;
      let body = item.text;
      if (time) body += moved ? ` ${time}` : ` at ${time}`;
      else if (moved) body = item.text.slice(0, -3);
      const members = await stores.crews.getMembers(item.crewId);
      const only = item.userIds ? new Set(item.userIds) : null;
      const candidates: string[] = members
        .map((m: { userId: string }) => m.userId)
        .filter((userId: string) => userId !== item.actorId && (!only || only.has(userId)));
      const prefs = await prefsFor(candidates);
      const recipients = candidates.filter((userId) => prefsAllow(prefs.get(userId), item.kind));
      await sendAll(recipients, (userId) => ({
        userId,
        actorId: item.actorId,
        type: 'crew_meeting_point',
        title: crew.name,
        body,
        data: dataFor(item.crewId),
        threadId: `crew-mp-${item.crewId}`,
      }));
    } catch (err: any) {
      warn('crew instant push failed', err, { crewId: item.crewId });
    }
  }

  async function toUsers(item: {
    crewId: string;
    crewName?: string;
    userIds: string[];
    text: string;
    type?: 'crew_update' | 'crew_nudge';
    /** The recipient can no longer open the crew (removed, crew deleted): link to the crew list and name no crew. */
    gone?: boolean;
    /** The member who caused the push. Owner removals and crew deletion pass none. */
    actorId?: string | null;
  }) {
    if (!enabled()) return;
    try {
      const title = item.gone
        ? 'Crew update'
        : item.crewName || (await stores.crews.getById(item.crewId))?.name || 'Festie';
      await sendAll(item.userIds, (userId) => ({
        userId,
        actorId: item.actorId ?? null,
        type: item.type ?? 'crew_update',
        title,
        body: item.text,
        data: item.gone ? { deepLink: appLink(config, '/crew') } : dataFor(item.crewId),
        threadId: `crew-${item.crewId}`,
      }));
    } catch (err: any) {
      warn('crew targeted push failed', err, { crewId: item.crewId });
    }
  }

  async function flushAll() {
    if (!enabled()) return;
    await Promise.allSettled([...pending.keys()].map((crewId) => flushCrew(crewId)));
  }

  return { queue, now, toUsers, flushAll };
}
