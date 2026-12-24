// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * The announced lineup (festivals.lineup): save-time normalising, coverage counts and server-side
 * interest conversion. The name keys, cover rule and conversion rule are shared with the clients.
 */

import { sanitizeString, sanitizeIdentifier, sanitizeLinkRecord } from './helpers/sanitize';
import { withTransaction } from './db/connection';
import { lockFestival } from './db/stores/festival-lock';
import {
  coverLineup,
  foldNameCore,
  lineupEntryKey,
  lineupEntryName,
  lineupFoldKey,
  lineupNameKey,
  type LineupCover,
} from '../packages/shared/src/utils/lineupCover';
import { planInterestConversion } from '../packages/shared/src/utils/guestPicks';

export { coverLineup, foldNameCore, lineupEntryKey, lineupEntryName, lineupFoldKey, lineupNameKey, planInterestConversion, type LineupCover };

export const MAX_LINEUP_ENTRIES = 500;
const MAX_LINKED_SETS = 10;

/** The date in the festival's zone, so "announced today" matches the organizer's calendar. */
export function todayInZone(timeZone: string | null | undefined, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
  } catch {
    // An unknown zone id falls back to UTC below.
  }
  return now.toISOString().slice(0, 10);
}

interface LineupIssue {
  code: 'lineup_duplicate' | 'lineup_id_duplicate';
  message: string;
}

/** Duplicate ids and duplicate entry keys. Line numbers are 1-based positions in the list. */
export function lineupIssues(lineup: any): LineupIssue[] {
  if (!Array.isArray(lineup)) return [];
  const issues: LineupIssue[] = [];
  const byKey = new Map<string, number[]>();
  const byId = new Map<string, number[]>();
  lineup.forEach((entry: any, index: number) => {
    const key = lineupEntryKey(entry);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), index + 1]);
    const id = sanitizeIdentifier(entry?.id, 100);
    if (id) byId.set(id, [...(byId.get(id) ?? []), index + 1]);
  });
  const lines = (list: number[]) => list.join(', ');
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const name = (lineup[list[0]! - 1]?.artists ?? []).map((artist: any) => artist?.name).join(' b2b ');
    issues.push({
      code: 'lineup_duplicate',
      message: `The announced lineup lists "${name}" more than once (lines ${lines(list)}). Remove the extra line. Two acts with the same name need artist notes, which arrive with the artist repository.`,
    });
  }
  for (const [id, list] of byId) {
    if (list.length < 2) continue;
    issues.push({ code: 'lineup_id_duplicate', message: `Duplicate announced lineup id: ${id} (lines ${lines(list)})` });
  }
  return issues;
}

interface NormalizeContext {
  createId: (prefix: string) => string;
  today: string;
}

/**
 * Cleans an incoming lineup. Assumes lineupIssues found no duplicates.
 * An entry without an id takes the id and announcedAt of the stored entry with the same key, so a
 * re-paste keeps its identity. announcedAt is server-owned: known ids keep the stored value and new
 * ids get today's date.
 */
export function normalizeLineup(incoming: any[], stored: any[], ctx: NormalizeContext) {
  const storedById = new Map<string, any>();
  const storedByKey = new Map<string, any>();
  for (const entry of stored ?? []) {
    storedById.set(entry.id, entry);
    storedByKey.set(lineupEntryKey(entry), entry);
  }
  const taken = new Set((incoming ?? []).map((entry) => sanitizeIdentifier(entry?.id, 100)).filter(Boolean));
  return (incoming ?? []).slice(0, MAX_LINEUP_ENTRIES).map((entry: any) => {
    const artists = (entry.artists ?? []).map((artist: any) => {
      const artistId = sanitizeIdentifier(artist.id, 100);
      return {
        ...(artistId ? { id: artistId } : {}),
        name: sanitizeString(artist.name, 300),
        links: sanitizeLinkRecord(artist.links),
      };
    });
    let id = sanitizeIdentifier(entry.id, 100);
    let known = id ? storedById.get(id) : undefined;
    if (!id) {
      const match = storedByKey.get(lineupEntryKey({ artists }));
      if (match && !taken.has(match.id)) {
        id = match.id;
        known = match;
        taken.add(id);
      }
    }
    return {
      id: id || ctx.createId('lu'),
      artists,
      displayName: sanitizeString(entry.displayName ?? '', 300) || null,
      tier: entry.tier ?? null,
      dayDate: entry.dayDate ?? null,
      status: entry.status === 'cancelled' ? 'cancelled' : 'announced',
      announcedAt: known?.announcedAt || ctx.today,
      linkedSetIds: (entry.linkedSetIds ?? [])
        .map((setId: any) => sanitizeIdentifier(setId, 100))
        .filter(Boolean)
        .slice(0, MAX_LINKED_SETS),
    };
  });
}

/** Drops non-http(s) links from a stored lineup on read, whatever wrote the row. */
export function cleanLineupLinks(lineup: any): any[] {
  if (!Array.isArray(lineup)) return [];
  return lineup.map((entry: any) => ({
    ...entry,
    artists: (entry?.artists ?? []).map((artist: any) => ({ ...artist, links: sanitizeLinkRecord(artist?.links) })),
  }));
}

interface ActsDayCoverage {
  /** Acts that are not cancelled, plus the sets that no listed act covers. */
  actsTotal: number;
  /** Acts on the timetable or with a day of their own. Every set sits on a day. */
  actsWithDay: number;
}

/** How many acts have a day. A set that covers an act counts once, as that act. */
export function actsDayCoverage(festival: any): ActsDayCoverage {
  const days: any[] = festival?.days ?? [];
  const lineup: any[] = Array.isArray(festival?.lineup) ? festival.lineup : [];
  const cover = coverLineup(lineup, days, festival?.b2bSeparator || 'b2b');
  const coveredSetIds = new Set<string>();
  let actsTotal = 0;
  let actsWithDay = 0;
  for (const entry of lineup) {
    const placed = cover[entry.id];
    if (!placed) continue;
    placed.setIds.forEach((id) => coveredSetIds.add(id));
    if (placed.state === 'cancelled') continue;
    actsTotal += 1;
    if (placed.state === 'scheduled' || placed.dayIndex >= 0) actsWithDay += 1;
  }
  for (const day of days) {
    for (const set of day?.sets ?? []) {
      if (coveredSetIds.has(set.id)) continue;
      actsTotal += 1;
      actsWithDay += 1;
    }
  }
  return { actsTotal, actsWithDay };
}

type ScheduleProgress = 'times' | 'days' | 'lineup';

/** How far a festival's schedule has come, for the picker badge. Null when it has no acts at all. */
export function scheduleProgress(festival: any): ScheduleProgress | null {
  const timed = (festival?.days ?? []).some((day: any) =>
    (day?.sets ?? []).some((set: any) => typeof set?.startTime === 'string' && set.startTime !== ''),
  );
  if (timed) return 'times';
  const { actsTotal, actsWithDay } = actsDayCoverage(festival);
  if (actsWithDay > 0) return 'days';
  return actsTotal > 0 ? 'lineup' : null;
}

// A release-day import can convert thousands of profiles; announce reads them this many at a time.
const ANNOUNCE_CHUNK = 50;

/**
 * Server-side conversion of interest marks into picks, run after commit by every writer that can add a
 * set or change names. It locks the festival row, so a concurrent save waits and every set id it reads
 * still exists. A failure is logged and leaves marks as they were: it never fails the writer.
 */
export function createInterestConversion({ pool, stores, emitter, log, config }: any) {
  /** Tells a user's open devices their marks or picks changed. A failure is logged only. */
  async function announce(profileIds: string[]) {
    if (profileIds.length === 0) return;
    try {
      const profiles: any[] = [];
      for (let i = 0; i < profileIds.length; i += ANNOUNCE_CHUNK) {
        const chunk = await Promise.all(profileIds.slice(i, i + ANNOUNCE_CHUNK).map((id) => stores.profiles.getById(id)));
        profiles.push(...chunk.filter(Boolean));
      }
      const users = await stores.users.getByIds([...new Set(profiles.map((p: any) => p.userId).filter(Boolean))]);
      for (const profile of profiles) {
        emitter.profileUpdated({ profile, user: users.get(profile.userId) ?? null, changedFields: { interests: true } });
      }
    } catch (error: any) {
      log.warn('interest announce failed', { error: error?.message });
    }
  }

  async function convertInTransaction(client: any, festivalId: string): Promise<string[]> {
    const locked = await lockFestival(client, festivalId);
    if (!locked?.published_at) return [];
    const festival = await stores.festivals.getById(festivalId, client);
    if (!festival?.lineup?.length) return [];
    const days = festival.days ?? [];
    const cover = coverLineup(festival.lineup, days, festival.b2bSeparator || 'b2b');
    const existingSetIds = new Set<string>(days.flatMap((day: any) => (day.sets ?? []).map((set: any) => set.id)));
    const { rows } = await client.query(
      `
      SELECT
        fp.id,
        fp.interests_json AS marks,
        COALESCE(
          (
            SELECT
              jsonb_object_agg(p.set_id, p.priority)
            FROM
              festival_profile_picks p
            WHERE
              p.profile_id = fp.id
          ),
          '{}'::jsonb
        ) AS picks
      FROM
        festival_profiles fp
      WHERE
        fp.festival_id = $1
        AND fp.deleted_at IS NULL
        AND fp.interests_json <> '{}'::jsonb
      ORDER BY
        fp.id
      FOR UPDATE OF
        fp
    `,
      [festivalId],
    );
    const now = new Date().toISOString();
    const changedIds: string[] = [];
    for (const row of rows) {
      const plan = planInterestConversion({
        marks: row.marks,
        picks: row.picks,
        cover,
        existingSetIds,
        maxPicks: config.MAX_PICKS,
        now,
      });
      if (!plan.changed) continue;
      const addedIds = Object.keys(plan.added);
      if (addedIds.length > 0) {
        await client.query(
          `INSERT INTO festival_profile_picks (profile_id, set_id, priority)
           SELECT $1, s, p FROM unnest($2::text[], $3::text[]) AS u(s, p)
           ON CONFLICT (profile_id, set_id) DO NOTHING`,
          [row.id, addedIds, addedIds.map((id) => plan.added[id])],
        );
      }
      // The new picks go first, so a pick the mirror already holds keeps its priority.
      await client.query(
        `
  UPDATE festival_profiles
  SET
    interests_json = $2::jsonb,
    picks_json = $3::jsonb || COALESCE(picks_json, '{}'::jsonb),
    updated_at = NOW()
  WHERE
    id = $1
`,
        [row.id, JSON.stringify(plan.marks), JSON.stringify(plan.added)],
      );
      changedIds.push(row.id);
    }
    return changedIds;
  }

  async function convertOnce(festivalId: string): Promise<number> {
    let changedIds: string[];
    try {
      changedIds = await withTransaction(pool, (client) => convertInTransaction(client, festivalId));
    } catch (error: any) {
      log.warn('interest conversion failed', { festivalId, error: error?.message });
      return 0;
    }
    await announce(changedIds);
    return changedIds.length;
  }

  // shortcut: in-flight state is per process (PM2 runs one instance), upgrade to an advisory lock if the app scales out.
  const running = new Map<string, { dirty: boolean; done: Promise<number> }>();

  /**
   * Resolves to the number of profiles whose marks changed. Calls for one festival coalesce: while a run
   * is in flight, further calls mark it dirty and share one trailing run, so a burst costs at most two
   * transactions on the festival lock.
   */
  function convert(festivalId: string): Promise<number> {
    const active = running.get(festivalId);
    if (active) {
      active.dirty = true;
      return active.done;
    }
    const state = { dirty: false, done: Promise.resolve(0) };
    state.done = (async () => {
      let changed = 0;
      try {
        do {
          state.dirty = false;
          changed += await convertOnce(festivalId);
        } while (state.dirty);
      } finally {
        running.delete(festivalId);
      }
      return changed;
    })();
    running.set(festivalId, state);
    return state.done;
  }

  return { convert, announce };
}
