// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Auto-archive of past festivals. Archived is not deleted: festivals.archived_at hides a festival from the main
 * list and makes it read-only (lib/archived-guard.ts), but keeps every crew, pick, rating and Wrap for good.
 * retention_cleanup() keys on deleted_at only, so it never touches an archived festival.
 */
import { AUDIT_ACTIONS } from './audit-actions.js';
import { FESTIVAL_DAY_START_HOUR, zonedWallTimeToMs } from './time-zone.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The moment a festival's last day ends: the day start hour (06:00, see CONTEXT.md "Day") of the next calendar day,
 * in the festival's own zone. Null for a missing or malformed date. An unknown zone falls back to UTC.
 */
export function festivalEndMs(lastDate: string | null | undefined, timeZone: string | null | undefined): number | null {
  const match = DATE_RE.exec(lastDate ?? '');
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const zoned = timeZone ? zonedWallTimeToMs(year, month, day + 1, FESTIVAL_DAY_START_HOUR, 0, timeZone) : NaN;
  return Number.isNaN(zoned) ? Date.UTC(year, month - 1, day + 1, FESTIVAL_DAY_START_HOUR, 0, 0) : zoned;
}

type ArchiveDeps = {
  pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };
  auditLog?: { insert: (entry: Record<string, unknown>) => Promise<unknown> };
  log: { warn: (msg: string, meta?: unknown) => void; info: (msg: string, meta?: unknown) => void };
  graceDays: number;
  now?: number;
};

/**
 * Archive every published festival whose last day ended more than `graceDays` ago. Skips deleted festivals, archived
 * ones, and ones an admin unarchived (archive_exempt). Safe to run again: the UPDATE only matches a festival that is
 * still active, so two overlapping runs archive each festival once. Returns the archived ids.
 */
export async function autoArchivePastFestivals({ pool, auditLog, log, graceDays, now = Date.now() }: ArchiveDeps): Promise<string[]> {
  // The SQL cut is coarse (a day of zone slack, UTC-14 to UTC+14); the exact end is checked per festival below.
  const { rows } = await pool.query(
    `SELECT f.id, f.name, f.time_zone AS "timeZone", MAX(d.date) AS "lastDate"
       FROM festivals f
       JOIN festival_days d ON d.festival_id = f.id AND d.date ~ '^\\d{4}-\\d{2}-\\d{2}$'
      WHERE f.deleted_at IS NULL AND f.archived_at IS NULL AND f.archive_exempt = FALSE AND f.published_at IS NOT NULL
      GROUP BY f.id
     HAVING MAX(d.date) < to_char($2::date - ($1::int - 1), 'YYYY-MM-DD')`,
    [graceDays, new Date(now).toISOString().slice(0, 10)],
  );
  const archived: string[] = [];
  for (const row of rows) {
    const endMs = festivalEndMs(row.lastDate, row.timeZone);
    if (endMs === null || now - endMs <= graceDays * DAY_MS) continue;
    try {
      const { rows: updated } = await pool.query(
        `
  UPDATE festivals
  SET
    archived_at = NOW()
  WHERE
    id = $1
    AND archived_at IS NULL
    AND deleted_at IS NULL
    AND archive_exempt = FALSE
  RETURNING
    id
`,
        [row.id],
      );
      if (updated.length === 0) continue;
      archived.push(row.id);
      await auditLog?.insert({
        actorType: 'system',
        action: AUDIT_ACTIONS.FESTIVAL_AUTO_ARCHIVED,
        targetType: 'festival',
        targetId: row.id,
        details_json: { name: row.name, lastDay: row.lastDate, graceDays },
      });
    } catch (err) {
      log.warn('festival auto-archive failed', { festivalId: row.id, error: (err as Error).message });
    }
  }
  if (archived.length > 0) log.info('festivals auto-archived', { count: archived.length, graceDays });
  return archived;
}
