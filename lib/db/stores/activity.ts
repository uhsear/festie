import { randomUUID } from 'crypto';
import type { Pool } from 'pg';
import { notBlockedBy, notBlockerOf } from './moderation';
import { decodeTimeIdCursor, encodeTimeIdCursor, takePage } from '../../pagination';
import { crewNameSql } from '../../helpers/crew-name';

/**
 * Write a feed row, then push it to the crew room. Never throws: a feed failure is logged and must not fail the request.
 * `exceptUserIds` get no push. It stays out of `entry` because the crew receives every field of `entry`.
 */
export function logCrewActivity(
  { stores, emitter, log }: any,
  entry: { crewId: string; userId: string; type: string; detail?: string | null },
  exceptUserIds?: string[],
) {
  return Promise.resolve()
    .then(() => stores.activity.log(entry))
    .then((id: string) => emitter?.crewActivityLogged({ crewId: entry.crewId, item: { id, ...entry }, exceptUserIds }))
    .catch((err: any) => log?.warn('crew activity log failed', { crewId: entry.crewId, type: entry.type, error: err?.message }));
}

// These details hold another member's name as text (old rows: the user id). purge_crew_activity() (migration 136)
// finds the name in the same place. The text before "(paid by" is typed by a member, so the last one counts.
const PAID_BY = /^(.*\.\d\d \(paid by )(.+)(\))$/s;
const PAYMENT = /^(.*?\d (?:to|from) )(.+)()$/s;
const NAME_ONLY = /^()(.+)()$/s;
const NAME_IN_DETAIL: Record<string, RegExp> = {
  'expense-added': PAID_BY,
  'expense-settled': PAYMENT,
  expense_settled: PAYMENT,
  'settlement-undone': PAYMENT,
  'payment-confirmed': PAYMENT,
  'payment-disputed': PAYMENT,
  'owner-changed': NAME_ONLY,
  sos_cleared: NAME_ONLY,
};

/**
 * Replaces, in place, the name in each crew_activity row's detail unless a current member of that row's crew has it.
 * Names from before a rename or an older purge match no account, so only the names of current members stay.
 */
export async function hideFormerMemberNames(pool: Pick<Pool, 'query'>, rows: any[]) {
  const named = rows.flatMap((row) => {
    const match = NAME_IN_DETAIL[row.type]?.exec(row.detail ?? '');
    return match ? [{ row, match }] : [];
  });
  if (!named.length) return;
  const { rows: members } = await pool.query(
    `
  SELECT
    cm.crew_id,
    u.id,
    u.username,
    u.display_name
  FROM
    crew_members cm
    JOIN users u ON u.id = cm.user_id
    AND u.deleted_at IS NULL
  WHERE
    cm.crew_id = ANY ($1)
`,
    [[...new Set(named.map(({ row }) => row.crew_id))]],
  );
  for (const { row, match } of named) {
    const isCurrent = members.some(
      (m: any) => m.crew_id === row.crew_id && [m.id, m.username, m.display_name].includes(match[2]),
    );
    if (!isCurrent) row.detail = `${match[1]}a crewmate${match[3]}`;
  }
}

export function createActivityStore(pool: Pool) {
  return {
    async log({ crewId, userId, type, detail }: any) {
      const id = randomUUID();
      await pool.query(
        `
  INSERT INTO
    crew_activity (id, crew_id, user_id, type, detail, created_at)
  VALUES
    ($1, $2, $3, $4, $5, NOW())
`,
        [id, crewId, userId, type, detail || null],
      );
      // Return the generated id so callers (e.g. SOS) can reference the durable
      // row in their broadcast payload. Existing callers ignore the return.
      return id;
    },

    async getByCrew(crewId: string, { cursor, limit = 50 }: any = {}, viewerId?: string) {
      const params: any[] = [crewId, limit + 1];
      let cursorClause = '';
      const decoded = decodeTimeIdCursor(cursor);
      if (decoded) {
        cursorClause = 'AND (a.created_at, a.id) < ($3::timestamptz, $4)';
        params.push(decoded.createdAt, decoded.id);
      }
      let blockClause = '';
      if (viewerId) {
        params.push(viewerId);
        const viewer = `$${params.length}`;
        // A blocked member's SOS stays visible to the blocker. An SOS from a member who blocked the viewer does not (owner decision 3).
        // A clear by someone else names the raiser in its detail only, so that name is matched to the viewer's blockers in this crew.
        // A battery line comes from a live-location fix, so a block hides it both ways.
        blockClause = `AND CASE
           WHEN a.type = 'sos_raised' THEN ${notBlockerOf('a.user_id', viewer)}
           WHEN a.type = 'sos_cleared' THEN ${notBlockerOf('a.user_id', viewer)} AND NOT EXISTS (
             SELECT 1 FROM user_blocks ub
             JOIN crew_members cm ON cm.user_id = ub.blocker_id AND cm.crew_id = a.crew_id
             JOIN users r ON r.id = ub.blocker_id
             WHERE ub.blocked_id = ${viewer} AND a.detail IN (r.display_name, r.username, r.id))
           WHEN a.type = 'battery-low' THEN ${notBlockedBy('a.user_id', viewer)} AND ${notBlockerOf('a.user_id', viewer)}
           ELSE ${notBlockedBy('a.user_id', viewer)} END`;
      }
      const { rows } = await pool.query(
        `SELECT a.id, a.crew_id, a.user_id, a.type, a.detail, a.created_at, ${crewNameSql('u')} AS username
         FROM crew_activity a
         JOIN users u ON u.id = a.user_id AND u.deleted_at IS NULL
         WHERE a.crew_id = $1
         ${cursorClause}
         ${blockClause}
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT $2`,
        params,
      );
      await hideFormerMemberNames(pool, rows);
      return takePage(rows, limit, (r) => encodeTimeIdCursor(r.created_at, r.id));
    },
  };
}
