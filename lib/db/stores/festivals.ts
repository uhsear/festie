import type { Pool, PoolClient } from 'pg';
import { withTransaction, withTransactionRetry } from '../connection';
import { dayPositions, inDateOrder } from '../../festival-days';
import { planMoveMarks, type StoredSet } from '../../set-moves';
import { cleanLineupLinks } from '../../lineup';
import { FESTIVAL_SELECT } from '../utils';
import type createUtils from '../utils';

type FestivalUtils = Pick<ReturnType<typeof createUtils>, 'buildFestivalRecords'>;

/** One VALUES row for buildMultiInsert. */
type Row = unknown[];

interface StageInput {
  id: string;
  name: string;
  color: string;
  latitude?: number | null;
  longitude?: number | null;
}

interface SetInput {
  id: string;
  artist: string;
  stageId: string;
  startTime: string;
  endTime: string;
  linkUrl?: string | null;
  artists?: unknown[];
  displayName?: string | null;
}

interface DayInput {
  label?: string;
  date?: string;
  sets?: SetInput[];
}

/** The festival fields create() and update() write. */
export interface FestivalWrite {
  id?: string;
  name?: string;
  location?: string;
  b2bSeparator?: string;
  latitude?: number | null;
  longitude?: number | null;
  timeZone?: string | null;
  mapConfig?: unknown;
  seriesId?: string | null;
  lineup?: unknown;
  updatedBy?: string | null;
  /** The owning organization, set when an organizer creates the festival. Null or absent: platform-owned. */
  organizationId?: string | null;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string | null;
  stages?: StageInput[];
  days?: DayInput[];
}

/** A rating of a set the save drops, as read before the delete. */
interface DroppedRating {
  user_id: unknown;
  rating: unknown;
  note: unknown;
  created_at: unknown;
  updated_at: unknown;
  artist: string;
  start_time: string;
}

/** The save found the festival changed, or gone, since the form loaded: the route answers 409 FESTIVAL_CHANGED. */
export class FestivalChangedError extends Error {
  constructor() {
    super('The festival changed since it was loaded.');
    this.name = 'FestivalChangedError';
  }
}

/** What update() may do inside its transaction, after it holds the festival row lock. */
export interface FestivalUpdateOptions {
  /** The updatedAt the form loaded. The save fails when another save changed the festival after that. */
  expectedUpdatedAt?: string;
  /**
   * The set ids the route counted picks and ratings for. When the festival holds a different set of ids
   * under the lock, the removal confirm was computed from stale data and the save fails with a 409.
   */
  storedSetIds?: string[];
  /** Runs after the token check and before the child rows are written; may return the days and lineup to write. */
  beforeChildren?: (client: PoolClient, fields: FestivalWrite) => Promise<{ days?: DayInput[]; lineup?: unknown[] } | void>;
  /** False for a write that is not an admin edit of the form (the venue geocode), so an open form stays current. */
  touchEdited?: boolean;
  /** Gets the crews whose day answers the save moved or dropped. A retried save calls it again, so keep the last list. */
  onCrewDaysMoved?: (crewIds: string[]) => void;
}

/**
 * Build a multi-row VALUES clause with parameterized placeholders.
 * @param rows - Array of row arrays, each with the same column count
 * @param startIdx - Starting $N index (1-based)
 * @returns { clause, params }
 */
export function buildMultiInsert(rows: Row[], startIdx: number = 1): { clause: string; params: unknown[] } {
  const params: unknown[] = [];
  let idx = startIdx;
  const tuples = rows.map((row) => {
    const placeholders = row.map((val) => {
      params.push(val);
      return `$${idx++}`;
    });
    return `(${placeholders.join(',')})`;
  });
  return { clause: tuples.join(','), params };
}

/**
 * Collect stages, days, and sets from a festival into flat row arrays
 * ready for batch INSERT. Returns { stageRows, dayRows, setRows, newSetIds, setIdentityMap }.
 */
function collectFestivalChildren(festivalId: string, festival: Pick<FestivalWrite, 'stages' | 'days'>) {
  const stageRows = (festival.stages || []).map((stage, sortOrder) => [
    festivalId,
    stage.id,
    stage.name,
    stage.color,
    sortOrder,
    stage.latitude ?? null,
    stage.longitude ?? null,
  ]);

  const dayRows: Row[] = [];
  const setRows: Row[] = [];
  const newSetIds = new Set<string>();
  const setIdentityMap = new Map<string, string>();

  for (const [dayIndex, day] of (festival.days || []).entries()) {
    dayRows.push([festivalId, dayIndex, day.label || '', day.date || '']);

    for (const [sortOrder, set] of (day.sets || []).entries()) {
      setRows.push([
        set.id,
        festivalId,
        dayIndex,
        set.artist,
        set.stageId,
        set.startTime,
        set.endTime,
        sortOrder,
        set.linkUrl || null,
        JSON.stringify(set.artists || []),
        set.displayName || null,
      ]);
      newSetIds.add(set.id);
      const key = `${set.artist}|${set.startTime}`;
      setIdentityMap.set(key, set.id);
    }
  }

  return { stageRows, dayRows, setRows, newSetIds, setIdentityMap };
}

/** Batch-insert stages in a single multi-row query. */
async function insertStagesBatch(client: PoolClient, rows: Row[]) {
  if (rows.length === 0) return;
  const { clause, params } = buildMultiInsert(rows);
  await client.query(
    `INSERT INTO festival_stages (festival_id, id, name, color, sort_order, latitude, longitude) VALUES ${clause}`,
    params,
  );
}

/** Batch-upsert stages by (festival_id, id), so existing stage rows (and their sets) survive. */
async function upsertStagesBatch(client: PoolClient, rows: Row[]) {
  if (rows.length === 0) return;
  const { clause, params } = buildMultiInsert(rows);
  await client.query(
    `INSERT INTO festival_stages (festival_id, id, name, color, sort_order, latitude, longitude) VALUES ${clause}
     ON CONFLICT (festival_id, id) DO UPDATE SET
       name = EXCLUDED.name,
       color = EXCLUDED.color,
       sort_order = EXCLUDED.sort_order,
       latitude = EXCLUDED.latitude,
       longitude = EXCLUDED.longitude`,
    params,
  );
}

/** Batch-insert days in a single multi-row query. */
async function insertDaysBatch(client: PoolClient, rows: Row[]) {
  if (rows.length === 0) return;
  const { clause, params } = buildMultiInsert(rows);
  await client.query(`INSERT INTO festival_days (festival_id, day_index, label, date) VALUES ${clause}`, params);
}

/** Batch-insert sets in a single multi-row query. */
export async function insertSetsBatch(client: PoolClient, rows: Row[]) {
  if (rows.length === 0) return;
  const { clause, params } = buildMultiInsert(rows);
  await client.query(
    `INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order, link_url, artists, display_name) VALUES ${clause}`,
    params,
  );
}

/**
 * Batch-upsert sets by id so a set that survives the save keeps its row, and with it every pick,
 * rating, note and caught mark. The move marks are cleared here and rewritten by writeMoveMarks.
 */
async function upsertSetsBatch(client: PoolClient, festivalId: string, rows: Row[]) {
  if (rows.length === 0) return;
  const { clause, params } = buildMultiInsert(rows);
  const result = await client.query(
    `INSERT INTO festival_sets (id, festival_id, day_index, artist, stage_id, start_time, end_time, sort_order, link_url, artists, display_name) VALUES ${clause}
     ON CONFLICT (id) DO UPDATE SET
       day_index = EXCLUDED.day_index,
       artist = EXCLUDED.artist,
       stage_id = EXCLUDED.stage_id,
       start_time = EXCLUDED.start_time,
       end_time = EXCLUDED.end_time,
       sort_order = EXCLUDED.sort_order,
       link_url = EXCLUDED.link_url,
       artists = EXCLUDED.artists,
       display_name = EXCLUDED.display_name,
       moved_at = NULL,
       moved_from = NULL
     WHERE festival_sets.festival_id = $${params.length + 1}`,
    [...params, festivalId],
  );
  if (result.rowCount !== rows.length) throw new Error('A set id in the save belongs to another festival.');
}

/**
 * Re-point the ratings of sets the save removes onto a new set with the same (artist, start_time),
 * so a set re-created under a new id keeps its ratings. Runs after the new sets exist.
 */
async function restoreRatingsBatch(client: PoolClient, ratingRows: DroppedRating[], setIdentityMap: Map<string, string>) {
  const mapped: Row[] = [];
  for (const r of ratingRows) {
    const newSetId = setIdentityMap.get(`${r.artist}|${r.start_time}`);
    if (newSetId) mapped.push([r.user_id, newSetId, r.rating, r.note, r.created_at, r.updated_at]);
  }
  if (mapped.length === 0) return;
  const { clause, params } = buildMultiInsert(mapped);
  await client.query(
    `INSERT INTO set_ratings (user_id, set_id, rating, note, created_at, updated_at) VALUES ${clause} ON CONFLICT (user_id, set_id) DO NOTHING`,
    params,
  );
}

/** Old days and set slots with their marks, read before the delete. */
async function readPriorSlots(client: PoolClient, festivalId: string) {
  const { rows } = await client.query(
    `
  SELECT
    f.published_at IS NOT NULL AS published,
    ARRAY(
      SELECT
        json_build_object('dayIndex', d.day_index, 'label', d.label, 'date', d.date)
      FROM
        festival_days d
      WHERE
        d.festival_id = f.id
      ORDER BY
        d.day_index
    ) AS days,
    ARRAY(
      SELECT
        json_build_object(
          'id',
          s.id,
          'dayIndex',
          s.day_index,
          'stageId',
          s.stage_id,
          'start',
          s.start_time,
          'end',
          s.end_time,
          'movedAt',
          s.moved_at,
          'movedFrom',
          s.moved_from
        )
      FROM
        festival_sets s
      WHERE
        s.festival_id = f.id
    ) AS sets
  FROM
    festivals f
  WHERE
    f.id = $1
`,
    [festivalId],
  );
  type OldDay = { dayIndex: number; label: string; date: string };
  const row: { published: boolean; days: OldDay[]; sets: StoredSet[] } | undefined = rows[0];
  return row ?? { published: false, days: [], sets: [] };
}

/**
 * Crew day answers and the undo of open lineup imports point to a day by its position, so they follow the days that
 * this save moves. The answers for a day that is gone go with it. Returns the crews whose answers changed.
 */
async function followMovedDays(
  client: PoolClient,
  festivalId: string,
  prior: Awaited<ReturnType<typeof readPriorSlots>>,
  days: DayInput[],
): Promise<string[]> {
  if (prior.days.length === 0) return [];
  const oldDays = prior.days.map((day) => ({ ...day, sets: prior.sets.filter((s) => s.dayIndex === day.dayIndex) }));
  // The stored positions can have a gap after an undo, so the old rows map back to their own day_index.
  const moved = new Map([...dayPositions(oldDays, days)].map(([i, to]) => [oldDays[i]!.dayIndex, to]));
  const from = [...moved.keys()];
  const dropped = await client.query(
    'DELETE FROM crew_member_days WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1) AND day_index <> ALL ($2::int[]) RETURNING crew_id',
    [festivalId, from],
  );
  const crewIds = new Set<string>(dropped.rows.map((r) => r.crew_id));
  if (from.every((day) => moved.get(day) === day)) return [...crewIds];

  // Two steps, because a position is part of the key: first past every real position, then to the new one.
  const shifted = await client.query(
    `
  UPDATE crew_member_days AS d
  SET
    day_index = m.new_day + 1000
  FROM
    unnest($2::int[], $3::int[]) AS m (old_day, new_day)
  WHERE
    d.crew_id IN (
      SELECT
        id
      FROM
        crews
      WHERE
        festival_id = $1
    )
    AND d.day_index = m.old_day
  RETURNING
    d.crew_id
`,
    [festivalId, from, [...moved.values()]],
  );
  for (const row of shifted.rows) crewIds.add(row.crew_id);
  await client.query(
    'UPDATE crew_member_days SET day_index = day_index - 1000 WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1) AND day_index >= 1000',
    [festivalId],
  );

  const at = (dayIndex: number) => moved.get(dayIndex) ?? -1;
  const imports = await client.query(
    'SELECT id, created_day_indexes AS days, updated_sets AS items FROM lineup_imports WHERE festival_id = $1 AND undone_at IS NULL',
    [festivalId],
  );
  for (const { id, days: created, items } of imports.rows) {
    const next = items.map((item: { dayIndex?: number; dayMove?: { from: number; to: number } }) => ({
      ...item,
      ...(item.dayIndex === undefined ? {} : { dayIndex: at(item.dayIndex) }),
      ...(item.dayMove ? { dayMove: { from: at(item.dayMove.from), to: at(item.dayMove.to) } } : {}),
    }));
    await client.query('UPDATE lineup_imports SET created_day_indexes = $2::int[], updated_sets = $3::jsonb WHERE id = $1', [
      id,
      created.map(at).filter((day: number) => day >= 0),
      JSON.stringify(next),
    ]);
  }
  return [...crewIds];
}

/** Compute and write the "moved" marks for sets that survive the save, in one statement. A draft gets no marks. */
async function writeMoveMarks(
  client: PoolClient,
  festivalId: string,
  prior: Awaited<ReturnType<typeof readPriorSlots>>,
  children: ReturnType<typeof collectFestivalChildren>,
) {
  if (!prior.published) return;
  const newDays = children.dayRows.map((r) => ({ dayIndex: r[1] as number, label: r[2] as string, date: r[3] as string }));
  const newSets = children.setRows.map((r) => ({
    id: r[0] as string,
    dayIndex: r[2] as number,
    stageId: r[4] as string,
    start: r[5] as string,
    end: r[6] as string,
  }));
  const marks = planMoveMarks(prior.days, prior.sets, newDays, newSets, new Date());
  if (marks.length === 0) return;
  await client.query(
    `
  UPDATE festival_sets AS fs
  SET
    moved_at = m.moved_at,
    moved_from = m.moved_from
  FROM
    unnest($2::text[], $3::timestamptz[], $4::jsonb[]) AS m (id, moved_at, moved_from)
  WHERE
    fs.festival_id = $1
    AND fs.id = m.id
`,
    [
      festivalId,
      marks.map((m) => m.id),
      marks.map((m) => m.movedAt.toISOString()),
      marks.map((m) => JSON.stringify(m.movedFrom)),
    ],
  );
}

/**
 * Upsert the sets by id, delete the sets the save drops, rewrite the days, then write "moved" marks.
 * Surviving sets keep their row, so picks, ratings, notes and caught marks stay attached.
 * Used by update. Returns the crews whose day answers changed.
 */
async function replaceChildRows(
  client: PoolClient,
  festivalId: string,
  children: ReturnType<typeof collectFestivalChildren>,
  days: DayInput[],
) {
  const { dayRows, setRows, newSetIds, setIdentityMap } = children;
  const priorSlots = await readPriorSlots(client, festivalId);
  const movedCrewIds = await followMovedDays(client, festivalId, priorSlots, days);
  const keptIds = [...newSetIds];

  // Ratings of dropped sets are re-pointed by (artist, start_time) after the new sets exist.
  const droppedRatings = await client.query(
    `
  SELECT
    r.user_id,
    r.rating,
    r.note,
    r.created_at,
    r.updated_at,
    s.artist,
    s.start_time
  FROM
    set_ratings r
    JOIN festival_sets s ON s.id = r.set_id
  WHERE
    s.festival_id = $1
    AND s.id <> ALL ($2::text[])
`,
    [festivalId, keptIds],
  );

  // These tables reference festival_sets without ON DELETE CASCADE, so they go before their sets.
  for (const table of ['set_ratings', 'festival_profile_notes', 'festival_profile_picks']) {
    await client.query(
      `DELETE FROM ${table} WHERE set_id IN (SELECT id FROM festival_sets WHERE festival_id = $1 AND id <> ALL ($2::text[]))`,
      [festivalId, keptIds],
    );
  }
  await client.query('DELETE FROM festival_sets WHERE festival_id = $1 AND id <> ALL ($2::text[])', [
    festivalId,
    keptIds,
  ]);
  await client.query('DELETE FROM festival_days WHERE festival_id = $1', [festivalId]);

  await insertDaysBatch(client, dayRows);
  await upsertSetsBatch(client, festivalId, setRows);
  await restoreRatingsBatch(client, droppedRatings.rows, setIdentityMap);
  await writeMoveMarks(client, festivalId, priorSlots, children);
  return movedCrewIds;
}

/** Deletes one festival and every row that references it. Runs inside the caller's transaction. */
async function deleteFestivalRows(client: PoolClient, festivalId: string) {
  // Crew grandchild rows (FK CASCADE from crews, but crews FK is RESTRICT from festivals)
  await client.query(
    'DELETE FROM crew_poll_votes WHERE poll_id IN (SELECT id FROM crew_polls WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1))',
    [festivalId],
  );
  await client.query('DELETE FROM crew_polls WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1)', [
    festivalId,
  ]);
  await client.query(
    'DELETE FROM crew_meeting_points WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1)',
    [festivalId],
  );
  await client.query('DELETE FROM crew_expenses WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1)', [
    festivalId,
  ]);
  await client.query('DELETE FROM crew_activity WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1)', [
    festivalId,
  ]);
  await client.query('DELETE FROM crew_members WHERE crew_id IN (SELECT id FROM crews WHERE festival_id = $1)', [
    festivalId,
  ]);
  // Crews (FK RESTRICT from festivals)
  await client.query('DELETE FROM crews WHERE festival_id = $1', [festivalId]);
  // Child rows of festival_sets (FK RESTRICT — must delete before sets)
  await client.query(
    'DELETE FROM set_ratings WHERE set_id IN (SELECT id FROM festival_sets WHERE festival_id = $1)',
    [festivalId],
  );
  await client.query(
    'DELETE FROM festival_profile_picks WHERE set_id IN (SELECT id FROM festival_sets WHERE festival_id = $1)',
    [festivalId],
  );
  await client.query(
    'DELETE FROM festival_profile_notes WHERE set_id IN (SELECT id FROM festival_sets WHERE festival_id = $1)',
    [festivalId],
  );
  // Festival child tables
  await client.query('DELETE FROM festival_sets WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM festival_stages WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM festival_days WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM festival_profiles WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM calendar_tokens WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM notification_counts WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM notification_topic_subs WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM lineup_imports WHERE festival_id = $1', [festivalId]);
  await client.query('DELETE FROM festivals WHERE id = $1', [festivalId]);
}

export default function createFestivalsStore(pool: Pool, utils: Partial<FestivalUtils>) {
  const { buildFestivalRecords } = utils as FestivalUtils;

  const festivals = {
    async readAll() {
      return buildFestivalRecords();
    },

    /** The number of festivals readAll returns, without building them. */
    async count(): Promise<number> {
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM festivals WHERE deleted_at IS NULL');
      return rows[0].n;
    },

    /** The names of the given festivals in one query, as an id to name map. Deleted festivals keep their name here. */
    async namesByIds(festivalIds: string[]): Promise<Map<string, string>> {
      const { rows } = await pool.query('SELECT id, name FROM festivals WHERE id = ANY($1::text[])', [festivalIds]);
      return new Map(rows.map((r: { id: string; name: string }) => [r.id, r.name]));
    },

    async softDelete(festivalId: string) {
      await pool.query('UPDATE festivals SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL', [festivalId]);
    },

    /**
     * Archive (kept, read-only) or unarchive a festival. Archiving again keeps the first timestamp. An unarchive sets
     * archive_exempt, so the auto-archive job leaves the festival alone; an archive clears it. Null when the festival
     * is missing or deleted.
     */
    async setArchived(festivalId: string, archived: boolean): Promise<{ archivedAt: Date | null } | null> {
      const result = await pool.query(
        `
  UPDATE festivals
  SET
    archived_at = CASE
      WHEN $2::boolean THEN COALESCE(archived_at, NOW())
      ELSE NULL
    END,
    archive_exempt = NOT $2::boolean
  WHERE
    id = $1
    AND deleted_at IS NULL
  RETURNING
    archived_at AS "archivedAt"
`,
        [festivalId, archived],
      );
      return result.rows[0] ?? null;
    },

    async restore(festivalId: string, userId: string | null = null) {
      const result = await pool.query(
        `
  UPDATE festivals
  SET
    deleted_at = NULL,
    updated_at = NOW(),
    updated_by = $2
  WHERE
    id = $1
    AND deleted_at IS NOT NULL
  RETURNING
    id,
    published_at AS "publishedAt"
`,
        [festivalId, userId],
      );
      return result.rows[0] || null;
    },

    // Keeps an earlier published_at and slug, so a second publish changes nothing visible.
    // `requestedOnly` publishes only while a review request waits, and answers null when none does.
    async publish(
      festivalId: string,
      userId: string | null = null,
      { requestedOnly = false } = {},
    ): Promise<{ publishedAt: string; slug: string | null } | null> {
      const run = () =>
        pool.query(
          `
  UPDATE festivals
  SET
    published_at = COALESCE(published_at, NOW()),
    slug = COALESCE(slug, festival_next_slug (id)),
    publish_requested_at = NULL,
    publish_review_note = NULL,
    updated_at = NOW(),
    updated_by = $2
  WHERE
    id = $1
    AND deleted_at IS NULL
    AND (
      NOT $3::boolean
      OR publish_requested_at IS NOT NULL
    )
  RETURNING
    published_at AS "publishedAt",
    slug
`,
          [festivalId, userId, requestedOnly],
        );
      let result;
      try {
        result = await run();
      } catch (error) {
        // Two publishes raced to one free slug; the retry sees the winner's row.
        if ((error as { code?: string })?.code !== '23505') throw error;
        result = await run();
      }
      return result.rows[0] || null;
    },

    /** The festival id behind a public page slug: published and not archived, else null. */
    async findPublicIdBySlug(slug: string): Promise<string | null> {
      const result = await pool.query(
        'SELECT id FROM festivals WHERE slug = $1 AND deleted_at IS NULL AND published_at IS NOT NULL',
        [slug],
      );
      return result.rows[0]?.id ?? null;
    },

    /** True for a published festival that is neither deleted nor archived. */
    async isPublishedAndActive(festivalId: string): Promise<boolean> {
      const result = await pool.query(
        'SELECT 1 FROM festivals WHERE id = $1 AND deleted_at IS NULL AND archived_at IS NULL AND published_at IS NOT NULL',
        [festivalId],
      );
      return (result.rowCount ?? 0) > 0;
    },

    /** Slugs of every public festival, for the sitemap. */
    async listPublicSlugs(): Promise<Array<{ slug: string; updatedAt: string }>> {
      const result = await pool.query(
        `
  SELECT
    slug,
    updated_at AS "updatedAt"
  FROM
    festivals
  WHERE
    slug IS NOT NULL
    AND deleted_at IS NULL
    AND published_at IS NOT NULL
  ORDER BY
    published_at,
    id
  LIMIT
    5000
`,
      );
      return result.rows.map((row) => ({ slug: row.slug, updatedAt: new Date(row.updatedAt).toISOString() }));
    },

    async listDeleted() {
      const result = await pool.query(
        `
  SELECT
    id,
    name,
    COALESCE(location, '') AS location,
    deleted_at AS "deletedAt",
    published_at AS "publishedAt"
  FROM
    festivals
  WHERE
    deleted_at IS NOT NULL
  ORDER BY
    deleted_at DESC
  LIMIT
    100
`,
      );
      return result.rows;
    },

    /** The id of the admin who last saved, published or restored the festival. */
    async getEditor(festivalId: string) {
      const result = await pool.query('SELECT updated_by AS "updatedBy" FROM festivals WHERE id = $1', [festivalId]);
      return result.rows[0]?.updatedBy ?? null;
    },

    /** Who loses access when the festival is deleted. */
    async countImpact(festivalId: string) {
      const result = await pool.query(
        `SELECT
           (SELECT COUNT(*) FROM festival_profiles WHERE festival_id = $1) AS profiles,
           (SELECT COUNT(*) FROM crews WHERE festival_id = $1) AS crews,
           (SELECT COUNT(*) FROM festival_profile_picks p
              JOIN festival_profiles fp ON fp.id = p.profile_id
             WHERE fp.festival_id = $1) AS picks`,
        [festivalId],
      );
      const row = result.rows[0] || {};
      return { profiles: Number(row.profiles) || 0, crews: Number(row.crews) || 0, picks: Number(row.picks) || 0 };
    },

    async getById(festivalId: string, db: { query: Pool['query'] } = pool) {
      const result = await db.query(
        `${FESTIVAL_SELECT}
      WHERE f.id = $1 AND f.deleted_at IS NULL
      `,
        [festivalId],
      );
      const row = result.rows[0];
      return row ? { ...row, lineup: cleanLineupLinks(row.lineup) } : null;
    },

    async hardDelete(festivalId: string) {
      return withTransaction(pool, (client) => deleteFestivalRows(client, festivalId));
    },

    async create(festival: FestivalWrite & { id: string }) {
      // Insert festival with stages, days, sets (wrapped in transaction for consistency)
      return withTransaction(pool, async (client) => {
        const createdAt = festival.createdAt || new Date().toISOString();
        const updatedAt = festival.updatedAt || createdAt;

        await client.query(
          'INSERT INTO festivals (id, name, location, created_at, updated_at, edited_at, b2b_separator, latitude, longitude, time_zone, map_config, published_at, updated_by, series_id, lineup, organization_id, created_by) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16)',
          [
            festival.id,
            festival.name,
            festival.location || '',
            createdAt,
            updatedAt,
            festival.b2bSeparator || 'b2b',
            festival.latitude ?? null,
            festival.longitude ?? null,
            festival.timeZone ?? null,
            festival.mapConfig == null ? null : JSON.stringify(festival.mapConfig),
            // Only the admin create route passes null (a draft); every other caller publishes.
            festival.publishedAt === undefined ? new Date().toISOString() : festival.publishedAt,
            festival.updatedBy ?? null,
            festival.seriesId ?? null,
            JSON.stringify(festival.lineup ?? []),
            festival.organizationId ?? null,
            festival.createdBy ?? null,
          ],
        );

        // Batch insert stages, days, and sets
        const { stageRows, dayRows, setRows } = collectFestivalChildren(festival.id, festival);
        await insertStagesBatch(client, stageRows);
        await insertDaysBatch(client, dayRows);
        await insertSetsBatch(client, setRows);
        // After the days, so the slug takes the first day's year. Drafts stay without one.
        await client.query(
          'UPDATE festivals SET slug = festival_next_slug(id) WHERE id = $1 AND slug IS NULL AND published_at IS NOT NULL',
          [festival.id],
        );

        const result = await client.query(
          `
          SELECT
            id,
            name,
            location,
            time_zone AS "timeZone",
            latitude,
            longitude,
            map_config AS "mapConfig",
            series_id AS "seriesId",
            created_at AS "createdAt",
            updated_at AS "updatedAt",
            published_at AS "publishedAt",
            slug
          FROM
            festivals
          WHERE
            id = $1
            AND deleted_at IS NULL
        `,
          [festival.id],
        );
        return result.rows[0] || null;
      });
    },

    async update(festivalId: string, fields: FestivalWrite, options: FestivalUpdateOptions = {}) {
      // fields: name, location, stages, days (wrapped in transaction for consistency)
      return withTransactionRetry(pool, async (client) => {
        const sets: string[] = [];
        const values: unknown[] = [];
        let idx = 1;

        if (fields.name !== undefined) {
          sets.push(`name = $${idx}`);
          values.push(fields.name);
          idx++;
        }
        if (fields.location !== undefined) {
          sets.push(`location = $${idx}`);
          values.push(fields.location);
          idx++;
        }
        if (fields.b2bSeparator !== undefined) {
          sets.push(`b2b_separator = $${idx}`);
          values.push(fields.b2bSeparator);
          idx++;
        }
        if (fields.latitude !== undefined) {
          sets.push(`latitude = $${idx}`);
          values.push(fields.latitude);
          idx++;
        }
        if (fields.longitude !== undefined) {
          sets.push(`longitude = $${idx}`);
          values.push(fields.longitude);
          idx++;
        }
        if (fields.timeZone !== undefined) {
          sets.push(`time_zone = $${idx}`);
          values.push(fields.timeZone ?? null);
          idx++;
        }
        if (fields.mapConfig !== undefined) {
          sets.push(`map_config = $${idx}`);
          values.push(fields.mapConfig == null ? null : JSON.stringify(fields.mapConfig));
          idx++;
        }
        if (fields.seriesId !== undefined) {
          sets.push(`series_id = $${idx}`);
          values.push(fields.seriesId ?? null);
          idx++;
        }
        if (fields.lineup !== undefined) {
          sets.push(`lineup = $${idx}::jsonb`);
          values.push(JSON.stringify(fields.lineup));
          idx++;
        }
        if (fields.updatedBy !== undefined) {
          sets.push(`updated_by = $${idx}`);
          values.push(fields.updatedBy);
          idx++;
        }
        sets.push(`updated_at = $${idx}`);
        if (options.touchEdited !== false) sets.push(`edited_at = $${idx}`);
        values.push(new Date().toISOString());
        idx++;
        values.push(festivalId);
        let where = `id = $${idx} AND deleted_at IS NULL`;
        idx++;
        // The token is the festival's last form edit. An artist sync, a publish and a restore move
        // updated_at but not edited_at, so they never make an open form stale. updated_at is always at
        // least edited_at, so a token read after the last edit passes. Compared at millisecond precision.
        if (options.expectedUpdatedAt !== undefined) {
          where += ` AND date_trunc('milliseconds', COALESCE(edited_at, updated_at)) <= date_trunc('milliseconds', $${idx}::timestamptz)`;
          values.push(options.expectedUpdatedAt);
        }

        // The first statement takes the festival row lock: every writer locks festivals before artists.
        const locked = await client.query(`UPDATE festivals SET ${sets.join(', ')} WHERE ${where}`, values);
        if (locked.rowCount === 0) {
          if (options.expectedUpdatedAt !== undefined) throw new FestivalChangedError();
          return null;
        }
        if (options.storedSetIds) {
          const { rows: current } = await client.query('SELECT id FROM festival_sets WHERE festival_id = $1', [festivalId]);
          const known = new Set(options.storedSetIds);
          if (current.length !== known.size || current.some((row: { id: string }) => !known.has(row.id))) throw new FestivalChangedError();
        }
        const prepared = await options.beforeChildren?.(client, fields);
        const days = prepared?.days ?? fields.days;
        const children = collectFestivalChildren(festivalId, { stages: fields.stages, days });
        if (prepared?.lineup !== undefined) {
          await client.query('UPDATE festivals SET lineup = $2::jsonb WHERE id = $1', [
            festivalId,
            JSON.stringify(prepared.lineup),
          ]);
        }

        // Upsert stages instead of delete-and-reinsert: festival_sets_stage_fkey is ON DELETE
        // CASCADE, so deleting a stage row would delete (or, with picks, fail on) its sets.
        const stageIds: string[] = (fields.stages || []).map((stage) => stage.id);
        if (fields.stages !== undefined) {
          await upsertStagesBatch(client, children.stageRows);
        }

        // Update days and sets if provided (batch insert with pick/rating preservation)
        if (days !== undefined) {
          const movedCrewIds = await replaceChildRows(client, festivalId, children, days);
          options.onCrewDaysMoved?.(movedCrewIds);
        }

        // Drop stages missing from the payload only once no set uses them, so this never
        // cascades into festival_sets. A map save without days keeps a stage that still has sets.
        if (fields.stages !== undefined) {
          await client.query(
            `DELETE FROM festival_stages st
             WHERE st.festival_id = $1
               AND NOT (st.id = ANY($2::text[]))
               AND NOT EXISTS (SELECT 1 FROM festival_sets s WHERE s.festival_id = st.festival_id AND s.stage_id = st.id)`,
            [festivalId, stageIds],
          );
        }

        const result = await client.query(
          `
          SELECT
            id,
            name,
            location,
            time_zone AS "timeZone",
            latitude,
            longitude,
            map_config AS "mapConfig",
            series_id AS "seriesId",
            created_at AS "createdAt",
            updated_at AS "updatedAt",
            published_at AS "publishedAt"
          FROM
            festivals
          WHERE
            id = $1
            AND deleted_at IS NULL
        `,
          [festivalId],
        );
        return result.rows[0] || null;
      });
    },

    /** Puts the days of a festival saved before saves kept date order in date order. Whatever points to a day follows it. */
    async sortDays(festivalId: string) {
      return festivals.update(
        festivalId,
        {},
        {
          touchEdited: false,
          beforeChildren: async (client) => {
            const days: DayInput[] = (await festivals.getById(festivalId, client))?.days ?? [];
            const sorted = inDateOrder(days);
            return sorted === days ? undefined : { days: sorted };
          },
        },
      );
    },

    /** True when the festival exists and is not soft-deleted. */
    async exists(festivalId: string): Promise<boolean> {
      const result = await pool.query('SELECT id FROM festivals WHERE id = $1 AND deleted_at IS NULL', [festivalId]);
      return result.rows.length > 0;
    },

    /** Rows in picks or ratings on these sets. `table` is one of two fixed names, never user input. */
    async countOnSets(table: 'festival_profile_picks' | 'set_ratings', setIds: string[]): Promise<number> {
      if (setIds.length === 0) return 0;
      const result = await pool.query(`SELECT COUNT(*) AS count FROM ${table} WHERE set_id = ANY($1)`, [setIds]);
      return Number.parseInt(result.rows[0]?.count ?? '0', 10) || 0;
    },

    /** The festival a set belongs to. A draft festival shows only when `includeDrafts` is true. */
    async locateSet(setId: string, includeDrafts: boolean): Promise<{ festivalId: string; published: boolean } | null> {
      const result = await pool.query(
        `SELECT fs.festival_id, (f.published_at IS NOT NULL) AS published FROM festival_sets fs JOIN festivals f ON f.id = fs.festival_id
         WHERE fs.id = $1 AND f.deleted_at IS NULL AND (f.published_at IS NOT NULL OR $2::boolean) LIMIT 1`,
        [setId, includeDrafts],
      );
      const row = result.rows[0];
      return row ? { festivalId: row.festival_id, published: row.published } : null;
    },

    /** The artists array of a set whose festival is not soft-deleted, or null when there is no such set. */
    async getSetArtists(setId: string): Promise<{ id: string; artists: any[] | null } | null> {
      const result = await pool.query(
        `
  SELECT
    fs.id,
    fs.artists
  FROM
    festival_sets fs
    JOIN festivals f ON fs.festival_id = f.id
    AND f.deleted_at IS NULL
  WHERE
    fs.id = $1
`,
        [setId],
      );
      return result.rows[0] ?? null;
    },

    /** Coordinates of a published, live festival, or null. */
    async getPublishedCoordinates(festivalId: string) {
      const result = await pool.query(
        'SELECT latitude, longitude, name FROM festivals WHERE id = $1 AND deleted_at IS NULL AND published_at IS NOT NULL',
        [festivalId],
      );
      return result.rows[0] ?? null;
    },
  };

  return festivals;
}
