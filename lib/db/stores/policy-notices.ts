import type { Pool } from 'pg';

// Postgres advisory lock key ("FESTIE_P"), next to the backfill and migration keys. Two sends never overlap.
const POLICY_NOTICE_LOCK_KEY = '5063544977519632208';

// Not deleted, has a verified email, not yet sent this notice. Sent regardless of marketing and re-engagement opt-outs:
// this is a transactional legal notice.
const ELIGIBLE_SQL = `
  FROM users u
  WHERE u.deleted_at IS NULL AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM policy_notice_sends s WHERE s.notice_id = $1 AND s.user_id = u.id)`;

export function createPolicyNoticesStore(pool: Pool) {
  return {
    /** Users already mailed this notice. */
    async countSent(noticeId: string): Promise<number> {
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM policy_notice_sends WHERE notice_id = $1', [noticeId]);
      return rows[0]?.n ?? 0;
    },

    /** Users who would still be mailed this notice. */
    async countEligible(noticeId: string): Promise<number> {
      const { rows } = await pool.query(`SELECT count(*)::int AS n ${ELIGIBLE_SQL}`, [noticeId]);
      return rows[0]?.n ?? 0;
    },

    /** Next eligible users after `afterId`, by id. */
    async eligibleBatch(noticeId: string, afterId: string, limit: number): Promise<Array<{ id: string; email: string }>> {
      const { rows } = await pool.query(`SELECT u.id, u.email ${ELIGIBLE_SQL} AND u.id > $2 ORDER BY u.id LIMIT $3`, [noticeId, afterId, limit]);
      return rows;
    },

    async recordSend(noticeId: string, userId: string): Promise<void> {
      await pool.query('INSERT INTO policy_notice_sends (notice_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [noticeId, userId]);
    },

    /** True when a different notice was mailed in the last 24 hours. */
    async hasOtherRecentSend(noticeId: string): Promise<boolean> {
      const { rows } = await pool.query("SELECT 1 FROM policy_notice_sends WHERE notice_id <> $1 AND sent_at > now() - interval '24 hours' LIMIT 1", [noticeId]);
      return rows.length > 0;
    },

    /** Pins the content hash on the first send of a notice, and returns the hash now pinned. */
    async pinContent(noticeId: string, contentHash: string, subject: string, actor: string): Promise<string | undefined> {
      await pool.query('INSERT INTO policy_notices (notice_id, content_hash, subject, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [noticeId, contentHash, subject, actor]);
      const { rows } = await pool.query('SELECT content_hash FROM policy_notices WHERE notice_id = $1', [noticeId]);
      return rows[0]?.content_hash;
    },

    /**
     * Takes the send lock on a dedicated connection. `held` is false when another send has it.
     * Always call `release()`: it unlocks, then returns the connection to the pool, or destroys it
     * when the unlock failed (a session that kept the lock must not be reused). It rejects with the unlock error.
     */
    async acquireSendLock(): Promise<{ held: boolean; release(): Promise<void> }> {
      const client = await pool.connect();
      let held = false;
      try {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1::bigint) AS locked', [POLICY_NOTICE_LOCK_KEY]);
        held = !!rows[0]?.locked;
      } catch (error) {
        client.release();
        throw error;
      }
      return {
        held,
        async release() {
          let unlocked = !held;
          let failure: unknown;
          if (held) {
            try {
              await client.query('SELECT pg_advisory_unlock($1::bigint)', [POLICY_NOTICE_LOCK_KEY]);
              unlocked = true;
            } catch (error) {
              failure = error;
            }
          }
          client.release(!unlocked);
          if (failure) throw failure;
        },
      };
    },
  };
}
