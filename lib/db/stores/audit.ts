import { randomUUID } from 'crypto';
import type { Pool } from 'pg';
import { decodeTimeIdCursor, encodeTimeIdCursor } from '../../pagination';

const ROW_COLUMNS = `
  id,
  actor_type AS "actorType",
  actor_id AS "actorId",
  action,
  target_type AS "targetType",
  target_id AS "targetId",
  details_json AS "detailsJson",
  ip,
  user_agent AS "userAgent",
  request_id AS "requestId",
  status,
  created_at AS "createdAt"
`;

/** The details of a row. Older rows hold their JSON as a string inside the JSONB column, so both forms are read. */
export function parseDetails(stored: any) {
  if (!stored) return null;
  if (typeof stored === 'object') return stored;
  try { return JSON.parse(stored); } catch { return null; }
}

const withDetails = (row: any) => ({ ...row, details: parseDetails(row.detailsJson) });

// JSONB rejects a NUL and half a surrogate pair, and the row would be lost with them. JSON.stringify writes both as
// \uXXXX escapes. The `\\.` branch consumes every other escape, so a typed backslash is never misread as one.
function detailsText(details: any): string | null {
  if (!details) return null;
  const json = typeof details === 'string' ? details : JSON.stringify(details);
  return json.replace(/\\u(?:0000|d[89a-f][0-9a-f]{2})|\\./g, (escape) => (escape.length > 2 ? '\\ufffd' : escape));
}

export default function createAuditStore(pool: Pool, _utils: any) {
  const auditLog = {
    async insert(entry: any) {
      const id = entry.id || randomUUID();
      const actorType = entry.actor_type || entry.actorType || 'unknown';
      const actorId = entry.actor_id || entry.actorId || null;
      const targetType = entry.target_type || entry.targetType || 'unknown';
      const targetId = entry.target_id || entry.targetId || null;
      const detailsJson = detailsText(entry.details_json || entry.detailsJson);

      const userAgent = entry.user_agent || entry.userAgent || null;
      const requestId = entry.request_id || entry.requestId || null;
      const status = entry.status || 'success';
      const organizationId = entry.organization_id || entry.organizationId || null;

      await pool.query(`
        INSERT INTO
          audit_log (
            id,
            actor_type,
            actor_id,
            action,
            target_type,
            target_id,
            details_json,
            ip,
            user_agent,
            request_id,
            status,
            organization_id,
            created_at
          )
        VALUES
          (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7,
            $8,
            $9,
            $10,
            $11,
            $12,
            NOW()
          )
      `, [id, actorType, actorId, entry.action, targetType, targetId, detailsJson, entry.ip || null, userAgent, requestId, status, organizationId]);

      return id;
    },

    // A row matches when its action equals any of `actions` or starts with any of
    // `actionPrefixes` (`festival.`). Both null or empty means no action filter.
    async query({ actorId, actorType, actions, actionPrefixes, targetId, resourceType, organizationId, from, to, limit = 50, cursor = null }: any = {}) {
      const maxLimit = 200;
      const finalLimit = Math.min(Math.max(1, limit || 50), maxLimit);

      // Keyset cursor is `${createdAt ISO}|${id}` so pagination walks the same
      // (created_at DESC, id DESC) order as the ORDER BY below -- id alone is a
      // random UUID (see insert()/randomUUID()) with no time ordering, so a
      // single-column id sort/cursor scrambled history. A stale pre-fix cursor
      // (bare id, no '|') has no createdAt half and is dropped, so callers
      // holding one just restart from page 1 instead of crashing the cast.
      const decoded = decodeTimeIdCursor(cursor);
      const cursorCreatedAt = decoded?.createdAt ?? null;
      const cursorId = decoded?.id ?? null;

      const params: any[] = [
        actorId || null,
        actions?.length ? actions : null,
        resourceType || null,
        from || null,
        to || null,
        cursorCreatedAt,
        cursorId,
        finalLimit,
        actorType || null,
        actionPrefixes?.length ? actionPrefixes : null,
        targetId || null,
        organizationId || null,
      ];

      const result = await pool.query(`
        SELECT ${ROW_COLUMNS}
        FROM audit_log
        WHERE ($1::TEXT IS NULL OR actor_id = $1::TEXT)
          AND (
            ($2::TEXT[] IS NULL AND $10::TEXT[] IS NULL)
            OR action = ANY(COALESCE($2::TEXT[], '{}'))
            OR EXISTS (SELECT 1 FROM unnest(COALESCE($10::TEXT[], '{}')) AS p(prefix) WHERE starts_with(action, p.prefix))
          )
          AND ($3::TEXT IS NULL OR target_type = $3::TEXT)
          AND ($4::TIMESTAMPTZ IS NULL OR created_at >= $4::TIMESTAMPTZ)
          AND ($5::TIMESTAMPTZ IS NULL OR created_at <= $5::TIMESTAMPTZ)
          AND ($6::TIMESTAMPTZ IS NULL OR (created_at, id) < ($6::TIMESTAMPTZ, $7::TEXT))
          AND ($9::TEXT IS NULL OR actor_type = $9::TEXT)
          AND ($11::TEXT IS NULL OR target_id = $11::TEXT)
          AND ($12::TEXT IS NULL OR organization_id = $12::TEXT)
        ORDER BY created_at DESC, id DESC
        LIMIT $8
      `, params);

      const rows = result.rows.map(withDetails);

      const nextCursor = rows.length === finalLimit
        ? encodeTimeIdCursor(rows[rows.length - 1].createdAt, rows[rows.length - 1].id)
        : null;

      return { rows, nextCursor };
    },

    async count({ actorId, actorType, actions, actionPrefixes, targetId, resourceType, organizationId, from, to }: any = {}) {
      const params: any[] = [
        actorId || null,
        actions?.length ? actions : null,
        resourceType || null,
        from || null,
        to || null,
        actorType || null,
        actionPrefixes?.length ? actionPrefixes : null,
        targetId || null,
        organizationId || null,
      ];

      const result = await pool.query(`
        SELECT COUNT(*) AS total
        FROM audit_log
        WHERE ($1::TEXT IS NULL OR actor_id = $1::TEXT)
          AND (
            ($2::TEXT[] IS NULL AND $7::TEXT[] IS NULL)
            OR action = ANY(COALESCE($2::TEXT[], '{}'))
            OR EXISTS (SELECT 1 FROM unnest(COALESCE($7::TEXT[], '{}')) AS p(prefix) WHERE starts_with(action, p.prefix))
          )
          AND ($3::TEXT IS NULL OR target_type = $3::TEXT)
          AND ($4::TIMESTAMPTZ IS NULL OR created_at >= $4::TIMESTAMPTZ)
          AND ($5::TIMESTAMPTZ IS NULL OR created_at <= $5::TIMESTAMPTZ)
          AND ($6::TEXT IS NULL OR actor_type = $6::TEXT)
          AND ($8::TEXT IS NULL OR target_id = $8::TEXT)
          AND ($9::TEXT IS NULL OR organization_id = $9::TEXT)
      `, params);

      return parseInt(result.rows[0]?.total || 0, 10);
    },

    // Rows where the user acted, was the target, or was the member in a crew_member row.
    async listForUser(userId: string, limit: number = 20) {
      const finalLimit = Math.min(Math.max(1, Math.trunc(Number(limit)) || 20), 50);
      const result = await pool.query(`
        SELECT ${ROW_COLUMNS}
        FROM audit_log
        WHERE actor_id = $1
           OR target_id = $1
           OR (target_type = 'crew_member' AND split_part(target_id, ':', 2) = $1)
        ORDER BY created_at DESC, id DESC
        LIMIT $2
      `, [userId, finalLimit]);
      return result.rows.map(withDetails);
    },

    async cleanup(retentionDays: any = 90) {
      const days = Math.max(1, Math.min(3650, Number.parseInt(retentionDays, 10) || 90));
      const result = await pool.query(
        `DELETE FROM audit_log WHERE created_at < NOW() - make_interval(days => $1)`,
        [days],
      );
      return result.rowCount;
    },
  };

  return auditLog;
}
