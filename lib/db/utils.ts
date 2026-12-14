import type { Pool, QueryResultRow } from 'pg';
import { parseJsonObject } from './connection';
import { cleanLineupLinks } from '../lineup';

/**
 * Build a parameterized `UPDATE <table> SET ... WHERE id = $n` statement.
 * `table` and every column name must come from code allowlists, never from input.
 * `sets` entries are [column, value] or [column, value, cast] (e.g. '::jsonb').
 * `rawSets` are appended verbatim and take no parameter (e.g. 'updated_at = NOW()').
 */
export function buildUpdate(
  table: string,
  sets: Array<[string, unknown] | [string, unknown, string]>,
  id: string,
  { rawSets = [], extraWhere = '', returning = '' }: { rawSets?: string[]; extraWhere?: string; returning?: string } = {},
) {
  const values: unknown[] = [];
  const assignments = sets.map(([column, value, cast = '']) => {
    values.push(value);
    return `${column} = $${values.length}${cast}`;
  });
  values.push(id);
  const where = `id = $${values.length}${extraWhere ? ` AND ${extraWhere}` : ''}`;
  const text = `UPDATE ${table} SET ${[...assignments, ...rawSets].join(', ')} WHERE ${where}${returning ? ` RETURNING ${returning}` : ''}`;
  return { text, values };
}

/**
 * Create utility functions that will be shared across all stores
 * @param pool - PostgreSQL connection pool
 * @returns Utility functions
 */
export default function createUtils(pool: Pool) {
  // Convert PostgreSQL Date objects to ISO strings for consistent serialization
  function toISOString<T>(value: T): T | string {
    if (!value) return value;
    return value instanceof Date ? value.toISOString() : String(value);
  }

  function mapProfileRow(row: QueryResultRow) {
    return {
      id: row.id,
      festivalId: row.festivalId,
      userId: row.userId,
      name: row.name,
      picks: parseJsonObject(row.picksJson, {}),
      notes: parseJsonObject(row.notesJson, {}),
      reminders: parseJsonObject(row.remindersJson, {}),
      interests: parseJsonObject(row.interestsJson, {}),
      createdAt: toISOString(row.createdAt),
      updatedAt: toISOString(row.updatedAt),
    };
  }

  /**
   * Build complete festival records in a single query using PostgreSQL
   * json_agg/json_build_object. Replaces the old 4-query waterfall pattern.
   * Returns all non-deleted festivals with stages, days, and sets nested.
   */
  async function buildFestivalRecords() {
    const result = await pool.query(`
      SELECT
        f.id,
        f.name,
        COALESCE(f.location, '') AS location,
        COALESCE(f.b2b_separator, 'b2b') AS "b2bSeparator",
        f.time_zone AS "timeZone",
        f.latitude,
        f.longitude,
        f.map_config AS "mapConfig",
        f.series_id AS "seriesId",
        f.created_at AS "createdAt",
        f.updated_at AS "updatedAt",
        f.published_at AS "publishedAt",
        f.archived_at AS "archivedAt",
        f.slug,
        f.lineup,
        COALESCE(
          (SELECT json_agg(
            json_build_object(
              'id', s.id, 'name', s.name, 'color', s.color,
              'latitude', s.latitude, 'longitude', s.longitude
            )
            ORDER BY s.sort_order ASC
          )
          FROM festival_stages s WHERE s.festival_id = f.id),
          '[]'::json
        ) AS stages,
        COALESCE(
          (SELECT json_agg(day_with_sets ORDER BY day_with_sets."dayIndex" ASC)
           FROM (
             SELECT
               d.day_index AS "dayIndex",
               COALESCE(d.label, '') AS label,
               COALESCE(d.date, '') AS date,
               COALESCE(
                 (SELECT json_agg(
                   (json_build_object(
                     'id', fs.id,
                     'artist', fs.artist,
                     'artists', COALESCE(fs.artists, '[]'::jsonb),
                     'stageId', fs.stage_id,
                     'startTime', fs.start_time,
                     'endTime', fs.end_time,
                     'linkUrl', fs.link_url
                   )::jsonb
                     || CASE WHEN fs.moved_at IS NULL THEN '{}'::jsonb
                             ELSE jsonb_build_object('movedAt', fs.moved_at, 'movedFrom', fs.moved_from) END
                     || CASE WHEN fs.display_name IS NULL THEN '{}'::jsonb
                             ELSE jsonb_build_object('displayName', fs.display_name) END)
                   ORDER BY fs.sort_order ASC
                 )
                 FROM festival_sets fs
                 WHERE fs.festival_id = f.id AND fs.day_index = d.day_index),
                 '[]'::json
               ) AS sets
             FROM festival_days d
             WHERE d.festival_id = f.id
           ) day_with_sets
          ),
          '[]'::json
        ) AS days
      FROM festivals f
      WHERE f.deleted_at IS NULL
      ORDER BY f.created_at ASC, f.id ASC
    `);

    return result.rows.map((row) => ({ ...row, lineup: cleanLineupLinks(row.lineup) }));
  }

  function parseMessageRow(row: QueryResultRow) {
    let reactions: Record<string, unknown> | null = null;
    if (row.reactionsJson) {
      try {
        reactions = JSON.parse(row.reactionsJson);
      } catch {
        reactions = null;
      }
    }
    return {
      id: row.id,
      festivalId: row.festivalId,
      userId: row.userId || null,
      username: row.username,
      text: row.text,
      timestamp: row.timestamp,
      ...(row.sequence != null ? { sequence: row.sequence } : {}),
      ...(reactions && Object.keys(reactions).length > 0 ? { reactions } : {}),
    };
  }

  return {
    toISOString,
    mapProfileRow,
    buildFestivalRecords,
    parseMessageRow,
  };
}
