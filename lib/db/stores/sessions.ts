import type { Pool } from 'pg';
import { withTransaction } from '../connection';

// Ending a user's sessions on purpose also stops the phones that kept alerts after their own session ran out.
const END_LAPSED_ALERTS = `
  WITH
    forgotten AS (
      DELETE FROM device_tokens
      WHERE
        user_id = $1
        AND session_token = 'expired'
    ),
    silenced AS (
      UPDATE device_tokens
      SET
        session_token = NULL
      WHERE
        user_id = $1
        AND session_token = 'expired-unlinked'
    )`;

/**
 * Delete sessions that nobody ended on purpose (run out, or pushed out by the session cap) and keep their phones'
 * alerts on. Signing out, removing a device and changing the password delete the session without this mark.
 */
async function deleteLapsedSessions(db: Pick<Pool, 'query'>, where: string, param: unknown): Promise<string[]> {
  const result = await db.query(
    `
    WITH
      ended AS (
        DELETE FROM user_sessions
        WHERE
          ${where}
        RETURNING
          token,
          user_id
      ),
      kept AS (
        UPDATE device_tokens d
        SET
          session_token = CASE
            WHEN d.session_token IS NULL THEN 'expired-unlinked'
            ELSE 'expired'
          END,
          -- The phone drops its own reminders when it finds the session gone, so the server sends them again.
          local_reminders_festival_id = NULL,
          local_reminders_covers_until = NULL
        WHERE
          d.session_token IN (
            SELECT
              token
            FROM
              ended
          )
          OR (
            d.session_token IS NULL
            AND d.user_id IN (
              SELECT
                user_id
              FROM
                ended
            )
            AND NOT EXISTS (
              SELECT
                1
              FROM
                user_sessions s
              WHERE
                s.user_id = d.user_id
                AND s.token NOT IN (
                  SELECT
                    token
                  FROM
                    ended
                )
            )
          )
      )
    SELECT
      token
    FROM
      ended
  `,
    [param],
  );
  return result.rows.map((row: any) => row.token);
}

export default function createSessionsStore(pool: Pool, _utils: any) {
  const sessions: any = {
    async createUserSession({ token, userId, username, createdAt, lastAccess, maxPerUser, deviceLabel, replaceToken, familyId }: any) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `
          INSERT INTO
            user_sessions (
              token,
              user_id,
              username,
              created_at,
              last_access,
              device_label,
              family_id
            )
          VALUES
            (
              $1,
              $2,
              $3,
              $4,
              $5,
              $6,
              COALESCE(
                $7::text,
                (
                  SELECT
                    family_id
                  FROM
                    user_sessions
                  WHERE
                    token = $8::text
                    AND user_id = $2
                )
              )
            )
        `,
          [token, userId, username, createdAt, lastAccess, deviceLabel ?? null, familyId ?? null, replaceToken ?? null],
        );

        // The same phone continues under the new session, so its push tokens move with it. A lapsed unlinked token
        // goes back to following any session of its user.
        await client.query(
          `
          UPDATE device_tokens
          SET
            session_token = CASE
              WHEN session_token = 'expired-unlinked' THEN NULL
              ELSE $1
            END
          WHERE
            user_id = $2
            AND (
              session_token = 'expired-unlinked'
              OR session_token IN (
                SELECT
                  token
                FROM
                  user_sessions
                WHERE
                  user_id = $2
                  AND token <> $1
                  AND (
                    token = $3::text
                    OR family_id = $4::text
                  )
              )
            )
        `,
          [token, userId, replaceToken ?? null, familyId ?? null],
        );

        // A rotating session leaves in the same transaction so it never counts toward eviction
        if (replaceToken) {
          await client.query('DELETE FROM user_sessions WHERE token = $1 AND user_id = $2', [replaceToken, userId]);
        }

        // FOR UPDATE locks rows to prevent concurrent session creation from racing on eviction count
        const sessionsResult = await client.query(
          'SELECT token FROM user_sessions WHERE user_id = $1 ORDER BY last_access ASC, token ASC FOR UPDATE',
          [userId],
        );
        const sessionTokens = sessionsResult.rows;
        const overflow = Math.max(0, sessionTokens.length - maxPerUser);
        const evictedTokens = sessionTokens.slice(0, overflow).map((session: any) => session.token);

        if (evictedTokens.length > 0) {
          await deleteLapsedSessions(client, 'token = ANY($1::text[])', evictedTokens);
        }

        return evictedTokens;
      });
    },

    async validateUserSession(token: string, sessionTtlMs: number) {
      const result = await pool.query(
        `
        SELECT
          token,
          user_id AS "userId",
          username,
          created_at AS "createdAt",
          last_access AS "lastAccess",
          reauth_at AS "reauthAt"
        FROM
          user_sessions
        WHERE
          token = $1
      `,
        [token],
      );

      const session = result.rows[0];
      if (!session) return null;

      const now = new Date();
      const createdAt = new Date(session.createdAt);
      if ((now as any) - (createdAt as any) > sessionTtlMs) {
        await deleteLapsedSessions(pool, 'token = $1', token);
        return null;
      }

      // Only update lastAccess if >60s has elapsed to reduce write pressure
      const lastAccess = new Date(session.lastAccess);
      if ((now as any) - (lastAccess as any) > 60_000) {
        await pool.query('UPDATE user_sessions SET last_access = $1 WHERE token = $2', [now, token]);
        return { ...session, lastAccess: now };
      }

      return session;
    },

    async listUserSessions(userId: string) {
      const result = await pool.query(
        `
        SELECT
          token,
          user_id AS "userId",
          username,
          created_at AS "createdAt",
          last_access AS "lastAccess",
          device_label AS "deviceLabel"
        FROM
          user_sessions
        WHERE
          user_id = $1
        ORDER BY
          last_access ASC,
          token ASC
      `,
        [userId],
      );
      return result.rows;
    },

    async markReauthenticated(tokenHash: string) {
      await pool.query('UPDATE user_sessions SET reauth_at = NOW() WHERE token = $1', [tokenHash]);
    },

    async deleteUserSession(token: string) {
      await pool.query('DELETE FROM user_sessions WHERE token = $1', [token]);
    },

    async deleteUserSessions(userId: string, exceptToken: string | null = null) {
      // One DELETE ... RETURNING: a session created concurrently is either deleted here or after the revoke, never skipped
      const result = exceptToken
        ? await pool.query(
            `${END_LAPSED_ALERTS} DELETE FROM user_sessions WHERE user_id = $1 AND token <> $2 RETURNING token, last_access`,
            [userId, exceptToken],
          )
        : await pool.query(`${END_LAPSED_ALERTS} DELETE FROM user_sessions WHERE user_id = $1 RETURNING token, last_access`, [
            userId,
          ]);
      return result.rows
        .sort((a: any, b: any) => +new Date(a.last_access) - +new Date(b.last_access) || (a.token < b.token ? -1 : 1))
        .map((session: any) => session.token);
    },

    async deleteExpiredUserSessions(sessionTtlMs: number) {
      const threshold = new Date(Date.now() - sessionTtlMs);
      return deleteLapsedSessions(pool, 'created_at <= $1', threshold);
    },

    async counts() {
      const userResult = await pool.query('SELECT COUNT(*) AS count FROM user_sessions');
      return {
        userSessions: parseInt(userResult.rows[0]?.count ?? 0, 10),
      };
    },
  };

  // ── Refresh Tokens (90-day, rotation) ────────────────────────────
  const refreshTokens = {
    // familyId ties a rotated token to the sign-in it descends from; a fresh sign-in starts its own family.
    async create({ token, userId, sessionToken, expiresAt, familyId }: any) {
      await pool.query(
        'INSERT INTO refresh_tokens (token, user_id, session_token, expires_at, family_id) VALUES ($1, $2, $3, $4, COALESCE($5, $1))',
        [token, userId, sessionToken, expiresAt, familyId ?? null],
      );
    },
    async validate(token: string) {
      const result = await pool.query(
        'SELECT token, user_id AS "userId", session_token AS "sessionToken", COALESCE(family_id, token) AS "familyId", created_at AS "createdAt", expires_at AS "expiresAt", revoked FROM refresh_tokens WHERE token = $1',
        [token],
      );
      const row = result.rows[0];
      if (!row) return null;
      // A revoked row stays: a rotated one is the evidence findRotated needs to spot a reused token.
      if (row.revoked) return null;
      if (new Date() > new Date(row.expiresAt)) {
        await pool.query('DELETE FROM refresh_tokens WHERE token = $1', [token]);
        return null;
      }
      // Defense-in-depth (H2): a refresh token is only valid while its linked
      // session still exists. Credential changes call invalidateUserSessions
      // (deleting user_sessions rows) + revokeAll; this check ensures a stale
      // token whose session was wiped cannot mint a new session even if the
      // revoke step was somehow missed. Tokens predating the session_token
      // link column (null) are left untouched for backward compatibility.
      if (row.sessionToken) {
        const sessionResult = await pool.query('SELECT 1 FROM user_sessions WHERE token = $1', [row.sessionToken]);
        if (sessionResult.rows.length === 0) {
          await pool.query('DELETE FROM refresh_tokens WHERE token = $1', [token]);
          return null;
        }
      }
      return row;
    },
    // Single-use spend: the row lock makes a concurrent second UPDATE re-check
    // `revoked = FALSE` and match nothing, so only one caller gets the user id.
    async claim(token: string): Promise<{ userId: string } | null> {
      const result = await pool.query(
        'UPDATE refresh_tokens SET revoked = TRUE, rotated_at = NOW() WHERE token = $1 AND revoked = FALSE AND expires_at > NOW() RETURNING user_id AS "userId"',
        [token],
      );
      return result.rows[0] ?? null;
    },
    // An unexpired token that was spent by a rotation: its family id and how long ago it was spent.
    // Tokens revoked any other way (revokeAll, revokeFamily) have no rotated_at and are not reuse.
    async findRotated(token: string): Promise<{ userId: string; familyId: string; ageMs: number } | null> {
      const result = await pool.query(
        `
  SELECT
    user_id AS "userId",
    COALESCE(family_id, token) AS "familyId",
    (
      EXTRACT(
        EPOCH
        FROM
          (NOW() - rotated_at)
      ) * 1000
    )::float8 AS "ageMs"
  FROM
    refresh_tokens
  WHERE
    token = $1
    AND revoked = TRUE
    AND rotated_at IS NOT NULL
    AND expires_at > NOW()
`,
        [token],
      );
      return result.rows[0] ?? null;
    },
    // Revoke every token of a family and delete its sessions: those stamped with the family id (this covers
    // sessions renewed through POST /auth/refresh) and those the family's tokens minted. Returns the deleted session hashes.
    async revokeFamily(familyId: string): Promise<string[]> {
      return withTransaction(pool, async (client) => {
        const tokens = await client.query(
          'UPDATE refresh_tokens SET revoked = TRUE WHERE (family_id = $1 OR token = $1) RETURNING session_token AS "sessionToken"',
          [familyId],
        );
        const sessionTokens = tokens.rows.map((row: any) => row.sessionToken).filter(Boolean);
        const deleted = await client.query(
          'DELETE FROM user_sessions WHERE family_id = $1 OR token = ANY($2::text[]) RETURNING token',
          [familyId, sessionTokens],
        );
        return deleted.rows.map((row: any) => row.token);
      });
    },
    async revokeAll(userId: string) {
      await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1 AND revoked = FALSE', [userId]);
    },
    // Rotated tokens outlive their rotation until they expire, so a replay stays detectable.
    async deleteExpired() {
      await pool.query('DELETE FROM refresh_tokens WHERE expires_at < NOW() OR (revoked = TRUE AND rotated_at IS NULL)');
    },
  };

  // ── Login Failure Tracking ───────────────────────────────────────
  const loginFailures = {
    async record(userId: string) {
      await pool.query(
        `
        INSERT INTO login_failures (user_id, consecutive_failures, last_failure_at)
        VALUES ($1, 1, $2)
        ON CONFLICT (user_id) DO UPDATE SET
          consecutive_failures = login_failures.consecutive_failures + 1,
          last_failure_at = $2
      `,
        [userId, new Date()],
      );
    },
    // Clears the account-wide count only.
    async resetTotal(userId: string) {
      await pool.query('DELETE FROM login_failures WHERE user_id = $1', [userId]);
    },
    // Clears the account-wide count and every per-IP count, so an admin unlock or a password reset frees all IPs.
    async reset(userId: string) {
      await pool.query('DELETE FROM login_failures WHERE user_id = $1', [userId]);
      await pool.query('DELETE FROM login_failure_ips WHERE user_id = $1', [userId]);
    },
    async get(userId: string) {
      const result = await pool.query(
        'SELECT consecutive_failures AS "consecutiveFailures", last_failure_at AS "lastFailureAt", locked_until AS "lockedUntil" FROM login_failures WHERE user_id = $1',
        [userId],
      );
      return result.rows[0] || null;
    },
    async lock(userId: string, lockedUntil: any) {
      await pool.query('UPDATE login_failures SET locked_until = $1 WHERE user_id = $2', [lockedUntil, userId]);
    },
    // Per (account, client IP): ipHash is an HMAC-SHA-256 hex digest of the client IP (IPv6: its /64), keyed with SESSION_SECRET.
    async recordIp(userId: string, ipHash: string) {
      await pool.query(
        `
        INSERT INTO login_failure_ips (user_id, ip_hash, consecutive_failures, last_failure_at)
        VALUES ($1, $2, 1, $3)
        ON CONFLICT (user_id, ip_hash) DO UPDATE SET
          consecutive_failures = login_failure_ips.consecutive_failures + 1,
          last_failure_at = $3
      `,
        [userId, ipHash, new Date()],
      );
    },
    async resetIp(userId: string, ipHash: string) {
      await pool.query('DELETE FROM login_failure_ips WHERE user_id = $1 AND ip_hash = $2', [userId, ipHash]);
    },
    async getIp(userId: string, ipHash: string) {
      const result = await pool.query(
        'SELECT consecutive_failures AS "consecutiveFailures", last_failure_at AS "lastFailureAt", locked_until AS "lockedUntil" FROM login_failure_ips WHERE user_id = $1 AND ip_hash = $2',
        [userId, ipHash],
      );
      return result.rows[0] || null;
    },
    // Rows nobody refreshed within the lockout window and that hold no active lock: they no longer count.
    async purgeStaleIps(windowMs: number) {
      const result = await pool.query(
        `DELETE FROM login_failure_ips
         WHERE last_failure_at < NOW() - make_interval(secs => $1) AND (locked_until IS NULL OR locked_until < NOW())`,
        [windowMs / 1000],
      );
      return result.rowCount ?? 0;
    },
    async lockIp(userId: string, ipHash: string, lockedUntil: any) {
      await pool.query('UPDATE login_failure_ips SET locked_until = $1 WHERE user_id = $2 AND ip_hash = $3', [
        lockedUntil,
        userId,
        ipHash,
      ]);
    },
  };

  // ── Metrics Rollups ──────────────────────────────────────────────
  const metricsRollups = {
    async insert(rollup: any) {
      await pool.query(
        `
        INSERT INTO
          metrics_rollups (
            bucket_start,
            bucket_end,
            total_requests,
            total_errors,
            avg_duration_ms,
            status_2xx,
            status_4xx,
            status_5xx,
            peak_connections,
            active_users
          )
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `,
        [
          rollup.bucketStart,
          rollup.bucketEnd,
          rollup.totalRequests,
          rollup.totalErrors,
          rollup.avgDurationMs,
          rollup.status2xx,
          rollup.status4xx,
          rollup.status5xx,
          rollup.peakConnections,
          rollup.activeUsers,
        ],
      );
    },
    async query(since: any, until: any, limit: number = 168) {
      const result = await pool.query(
        `
  SELECT
    id,
    bucket_start,
    bucket_end,
    total_requests,
    total_errors,
    avg_duration_ms,
    p95_duration_ms,
    status_2xx,
    status_4xx,
    status_5xx,
    peak_connections,
    active_users,
    created_at
  FROM
    metrics_rollups
  WHERE
    bucket_start >= $1
    AND bucket_start < $2
  ORDER BY
    bucket_start DESC
  LIMIT
    $3
`,
        [since, until, limit],
      );
      return result.rows;
    },
  };

  sessions.refreshTokens = refreshTokens;
  sessions.loginFailures = loginFailures;
  sessions.metricsRollups = metricsRollups;

  return sessions;
}
