// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { Pool } from 'pg';
import { withTransaction } from '../connection';
import { buildUpdate } from '../utils';

/** Placeholder owner of the expenses a hard-deleted user paid (migration 116). Never a sign-in identity. */
export const DELETED_USER_ID = 'deleted-user';

export default function createUsersStore(pool: Pool, utils: any) {
  const { toISOString } = utils;

  const COLUMN_MAP: Record<string, string> = {
    username: 'username',
    displayName: 'display_name',
    email: 'email',
    passwordHash: 'password_hash',
    avatarKey: 'avatar_key',
    avatarVersion: 'avatar_version',
    avatarUpdatedAt: 'avatar_updated_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at',
    tosAcceptedAt: 'tos_accepted_at',
    tosVersion: 'tos_version',
    emailVerifiedAt: 'email_verified_at',
    venmoHandle: 'venmo_handle',
    cashappCashtag: 'cashapp_cashtag',
    paypalHandle: 'paypal_handle',
    publicSchedule: 'public_schedule',
    sharePicksDiscord: 'share_picks_discord',
  };

  // Sharing off, with its consent record cleared. Used wherever the grant ends, so none can leave a stale record.
  const CLEAR_DISCORD_SHARING =
    'share_picks_discord = FALSE, share_picks_discord_at = NULL, share_picks_discord_copy_version = NULL';

  const ALLOWED_UPDATE_KEYS = new Set([...Object.keys(COLUMN_MAP), ...Object.values(COLUMN_MAP)]);

  function toColumn(key: string): string {
    if (!ALLOWED_UPDATE_KEYS.has(key)) throw new Error(`Invalid column key: ${key}`);
    return COLUMN_MAP[key] || key;
  }

  const USER_COLUMNS = `
    id, username, email,
    display_name AS "displayName",
    password_hash AS "passwordHash",
    avatar_key AS "avatarKey",
    avatar_version AS "avatarVersion",
    avatar_updated_at AS "avatarUpdatedAt",
    tos_accepted_at AS "tosAcceptedAt",
    tos_version AS "tosVersion",
    email_verified_at AS "emailVerifiedAt",
    venmo_handle AS "venmoHandle",
    cashapp_cashtag AS "cashappCashtag",
    paypal_handle AS "paypalHandle",
    public_schedule AS "publicSchedule",
    share_picks_discord AS "sharePicksDiscord",
    date_of_birth AS "dateOfBirth",
    created_at AS "createdAt",
    updated_at AS "updatedAt",
    deleted_at AS "deletedAt"
  `;

  function normalizeRow(row: any) {
    if (!row) return null;
    return {
      ...row,
      displayName: row.displayName || null,
      avatarKey: row.avatarKey || null,
      avatarVersion: row.avatarVersion || null,
      avatarUpdatedAt: toISOString(row.avatarUpdatedAt) || null,
      tosAcceptedAt: toISOString(row.tosAcceptedAt) || null,
      tosVersion: row.tosVersion || null,
      createdAt: toISOString(row.createdAt),
      updatedAt: toISOString(row.updatedAt) || null,
      deletedAt: toISOString(row.deletedAt) || null,
      email: row.email || null,
      emailVerifiedAt: toISOString(row.emailVerifiedAt) || null,
      venmoHandle: row.venmoHandle || null,
      cashappCashtag: row.cashappCashtag || null,
      paypalHandle: row.paypalHandle || null,
      publicSchedule: row.publicSchedule === true,
      dateOfBirth: row.dateOfBirth || null,
    };
  }

  const users: any = {
    async readAll() {
      const result = await pool.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE deleted_at IS NULL ORDER BY created_at ASC, id ASC`,
      );
      return result.rows.map(normalizeRow);
    },

    async getById(userId: string) {
      const result = await pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL`, [
        userId,
      ]);
      return normalizeRow(result.rows[0]);
    },

    // Enabling locks the users row first, as the Discord unlink does, so the identity check below sees the
    // unlink's committed delete. A single UPDATE with EXISTS would check a stale snapshot after waiting on that lock.
    // Returns false when enabling without a linked Discord identity, or when the user is gone.
    // Enabling records when and under which consent text (copyVersion) the grant was made; disabling clears both.
    async setDiscordSharing(userId: string, enabled: boolean, copyVersion: string | null): Promise<boolean> {
      if (!enabled) {
        const result = await pool.query(
          `UPDATE users SET ${CLEAR_DISCORD_SHARING}, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL`,
          [userId],
        );
        return (result.rowCount ?? 0) > 0;
      }
      return withTransaction(pool, async (client: any) => {
        const locked = await client.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [userId]);
        if (locked.rowCount === 0) return false;
        const result = await client.query(
          `UPDATE users SET share_picks_discord = TRUE, share_picks_discord_at = NOW(),
             share_picks_discord_copy_version = $2, updated_at = NOW()
           WHERE id = $1 AND EXISTS (SELECT 1 FROM user_identities WHERE user_id = $1 AND provider = 'discord')`,
          [userId, copyVersion],
        );
        return (result.rowCount ?? 0) > 0;
      });
    },

    async getByIds(userIds: string[]) {
      if (!userIds || userIds.length === 0) return new Map();
      const result = await pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = ANY($1) AND deleted_at IS NULL`, [
        userIds,
      ]);
      const map = new Map();
      for (const row of result.rows) {
        map.set(row.id, normalizeRow(row));
      }
      return map;
    },

    // For callers that only build avatar URLs: no password hash, email or birth date leaves the database.
    async getAvatarsByIds(userIds: string[]): Promise<Map<string, { id: string; avatarKey: string | null; avatarVersion: string | null }>> {
      if (userIds.length === 0) return new Map();
      const result = await pool.query(
        'SELECT id, avatar_key AS "avatarKey", avatar_version AS "avatarVersion" FROM users WHERE id = ANY($1) AND deleted_at IS NULL',
        [userIds],
      );
      return new Map(result.rows.map((row: any) => [row.id, row]));
    },

    async getByUsername(username: string) {
      const result = await pool.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE username = $1 AND id <> $2 AND deleted_at IS NULL LIMIT 1`,
        [username, DELETED_USER_ID],
      );
      return normalizeRow(result.rows[0]);
    },

    // Caller lower-cases the address; deleted accounts are excluded on purpose.
    async getByEmail(email: string) {
      const result = await pool.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE LOWER(email) = $1 AND id <> $2 AND deleted_at IS NULL LIMIT 1`,
        [email, DELETED_USER_ID],
      );
      return normalizeRow(result.rows[0]);
    },

    // A soft-deleted account still inside its 30-day grace window. The bound
    // matches the copy even if the pg_cron purge runs late.
    async findDeletedByUsername(username: string) {
      const result = await pool.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE username = $1 AND id <> $2 AND deleted_at IS NOT NULL AND deleted_at > NOW() - INTERVAL '30 days' LIMIT 1`,
        [username, DELETED_USER_ID],
      );
      return normalizeRow(result.rows[0]);
    },

    async findDeletedByEmail(email: string) {
      const result = await pool.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE LOWER(email) = $1 AND id <> $2 AND deleted_at IS NOT NULL AND deleted_at > NOW() - INTERVAL '30 days' ORDER BY deleted_at DESC LIMIT 1`,
        [email, DELETED_USER_ID],
      );
      return normalizeRow(result.rows[0]);
    },

    // `update` filters `deleted_at IS NULL`, so it cannot clear a soft delete.
    async reactivate(userId: string) {
      if (userId === DELETED_USER_ID) return;
      await pool.query(
        'UPDATE users SET deleted_at = NULL, deleted_by = NULL, deletion_reason = NULL, updated_at = NOW() WHERE id = $1 AND id <> $2 AND deleted_at IS NOT NULL',
        [userId, DELETED_USER_ID],
      );
    },

    async softDelete(userId: string, { deletedBy, reason }: { deletedBy?: string; reason?: string } = {}) {
      await pool.query(
        `UPDATE users SET deleted_at = NOW(), deleted_by = $2, deletion_reason = $3, ${CLEAR_DISCORD_SHARING} WHERE id = $1 AND deleted_at IS NULL`,
        [userId, deletedBy || null, reason || null],
      );
    },

    async purgeDeleted(daysOld: any) {
      const days = Math.max(0, parseInt(daysOld, 10));
      if (isNaN(days)) return;
      await pool.query(
        `DELETE FROM users WHERE deleted_at IS NOT NULL AND deleted_at < NOW() - INTERVAL '1 day' * $1`,
        [days],
      );
    },

    async create({ id, username, passwordHash, email, dateOfBirth, createdAt, tosAcceptedAt, tosVersion, emailVerifiedAt }: any) {
      await pool.query(
        'INSERT INTO users (id, username, password_hash, email, date_of_birth, created_at, tos_accepted_at, tos_version, email_verified_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [
          id,
          username,
          passwordHash,
          email || null,
          dateOfBirth || null,
          createdAt || new Date().toISOString(),
          tosAcceptedAt || null,
          tosVersion || null,
          emailVerifiedAt || null,
        ],
      );
      return this.getById(id);
    },

    async update(userId: string, fields: Record<string, any>) {
      // Enabling needs the linked-identity check and the consent record, which only setDiscordSharing writes.
      if (fields.sharePicksDiscord === true) throw new Error('users.update cannot turn on Discord sharing: use setDiscordSharing');
      // Turning sharing off (Stop all sharing) or soft-deleting the account (DELETE /account) ends the Discord grant, so
      // it clears the consent record like setDiscordSharing(false). Otherwise a restore inside 30 days would resume sharing.
      const endsDiscordGrant = fields.sharePicksDiscord === false || Boolean(fields.deletedAt);
      const sets: Array<[string, unknown]> = Object.entries(fields)
        .map(([key, val]): [string, unknown] => [toColumn(key), val])
        .filter(([column]) => !(endsDiscordGrant && column === 'share_picks_discord'));
      if (endsDiscordGrant) {
        sets.push(['share_picks_discord', false], ['share_picks_discord_at', null], ['share_picks_discord_copy_version', null]);
      }
      sets.push(['updated_at', new Date().toISOString()]);
      const q = buildUpdate('users', sets, userId, { extraWhere: 'deleted_at IS NULL', returning: USER_COLUMNS });
      const result = await pool.query(q.text, q.values);
      return normalizeRow(result.rows[0]);
    },

    async delete(userId: string, { deletedBy, reason }: { deletedBy?: string; reason?: string } = {}) {
      const user = await this.getById(userId);
      if (!user) return null;
      await pool.query(
        `UPDATE users SET deleted_at = NOW(), updated_at = NOW(), deleted_by = $2, deletion_reason = $3, ${CLEAR_DISCORD_SHARING} WHERE id = $1 AND deleted_at IS NULL`,
        [userId, deletedBy || null, reason || null],
      );
      return user;
    },

    async hardDelete(userId: string) {
      // Migration 031 changed all user FKs from CASCADE to RESTRICT,
      // so we must delete child rows explicitly inside a transaction.
      return withTransaction(pool, async (client) => {
        await client.query('DELETE FROM set_ratings WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM notification_topic_subs WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM notification_preferences WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM notification_log WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM notification_counts WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM device_tokens WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM calendar_tokens WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM festival_profiles WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM crew_poll_votes WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM crew_polls WHERE created_by = $1', [userId]);
        await client.query('DELETE FROM crew_meeting_points WHERE created_by = $1', [userId]);
        await client.query('DELETE FROM crew_members WHERE user_id = $1', [userId]);
        // crew_member_status.user_id has no FK to users (migration 051) — RESTRICT
        // wouldn't even block this delete, the rows (incl. GPS/ETA breadcrumbs) would
        // just orphan silently, so purge explicitly.
        await client.query('DELETE FROM crew_member_status WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM crew_packing_items WHERE created_by = $1', [userId]);
        await client.query('DELETE FROM crew_ride_offers WHERE created_by = $1', [userId]);
        // Keep the expenses so the other members' balances stay put; migration 116 seeds the placeholder.
        await client.query('UPDATE crew_expenses SET paid_by = $2 WHERE paid_by = $1', [userId, DELETED_USER_ID]);
        await client.query('DELETE FROM crew_activity WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM login_failures WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM email_verification_tokens WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM password_reset_tokens WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM user_sessions WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);

        // Crews the user created are ON DELETE RESTRICT (migration 031, deliberate —
        // a user deletion must not silently destroy a crew that other members are in).
        // Transfer ownership to the longest-standing remaining member; delete the crew
        // only if the departing user was its sole member (crew_id children all cascade).
        // Runs before the user row is deleted so created_by no longer references it.
        const { rows: ownedCrews } = await client.query('SELECT id FROM crews WHERE created_by = $1', [
          userId,
        ]);
        for (const owned of ownedCrews) {
          const { rows: heirs } = await client.query(
            `
  SELECT
    cm.user_id
  FROM
    crew_members cm
    JOIN users u ON u.id = cm.user_id
    AND u.deleted_at IS NULL
  WHERE
    cm.crew_id = $1
    AND cm.user_id <> $2
  ORDER BY
    cm.joined_at ASC
  LIMIT
    1
`,
            [owned.id, userId],
          );
          if (heirs[0]) {
            await client.query('UPDATE crews SET created_by = $1, updated_at = NOW() WHERE id = $2', [
              heirs[0].user_id,
              owned.id,
            ]);
            await client.query("UPDATE crew_members SET role = 'owner' WHERE crew_id = $1 AND user_id = $2", [
              owned.id,
              heirs[0].user_id,
            ]);
          } else {
            await client.query('DELETE FROM crews WHERE id = $1', [owned.id]);
          }
        }

        const { rows } = await client.query('DELETE FROM users WHERE id = $1 RETURNING *', [userId]);
        return rows[0] ? normalizeRow(rows[0]) : null;
      });
    },

    async count() {
      const { rows } = await pool.query('SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL');
      return parseInt(rows[0]?.count ?? 0, 10);
    },

    countActive: (...args: any[]) => users.count(...args),

    /**
     * One keyset page for the admin list plus the filtered total. Rows sort by created_at cut to milliseconds (the
     * precision a cursor carries), then id, so a page never repeats or skips the row its cursor names.
     * `search` is lower case and matches the username or email as a substring. `after` is the last row of the previous page.
     */
    async adminPage({ search, after, limit }: { search: string | null; after: { createdAt: string; id: string } | null; limit: number }) {
      const where = ['deleted_at IS NULL'];
      const params: unknown[] = [];
      if (search) {
        params.push(search);
        where.push(`(position($${params.length} IN lower(username)) > 0 OR position($${params.length} IN lower(email)) > 0)`);
      }
      const total = await pool.query(`SELECT count(*)::int AS n FROM users WHERE ${where.join(' AND ')}`, params);
      if (after) {
        params.push(after.createdAt, after.id);
        where.push(`(date_trunc('milliseconds', created_at), id) > ($${params.length - 1}::timestamptz, $${params.length})`);
      }
      params.push(limit + 1);
      const { rows } = await pool.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE ${where.join(' AND ')} ORDER BY date_trunc('milliseconds', created_at) ASC, id ASC LIMIT $${params.length}`,
        params,
      );
      return { rows: rows.map(normalizeRow), total: total.rows[0].n as number };
    },

    /** True when a live user holds this email, compared case-insensitively. */
    async emailInUse(email: string): Promise<boolean> {
      const { rows } = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL', [
        email.toLowerCase(),
      ]);
      return rows.length > 0;
    },

    /** Username of a user soft-deleted in the last 30 days, never the placeholder owner; null otherwise. */
    async findRecentlyDeletedUsername(userId: string): Promise<string | null> {
      const { rows } = await pool.query(
        "SELECT username FROM users WHERE id = $1 AND id <> $2 AND deleted_at > NOW() - INTERVAL '30 days'",
        [userId, DELETED_USER_ID],
      );
      return rows[0]?.username ?? null;
    },

    /** Hard-delete a user that just signed up. Profiles it claimed go back to unclaimed: festival_profiles.user_id is RESTRICT. */
    async discard(userId: string) {
      await withTransaction(pool, async (client: any) => {
        await client.query('UPDATE festival_profiles SET user_id = NULL WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM users WHERE id = $1', [userId]);
      });
    },
    /** Admin user detail: the user's live festival profiles with pick counts, newest first. */
    async detailFestivals(userId: string) {
      const { rows } = await pool.query(
        `
  SELECT
    fp.festival_id AS "festivalId",
    f.name AS "festivalName",
    fp.name AS "profileName",
    fp.created_at AS "joinedAt",
    COUNT(p.set_id)::int AS picks
  FROM
    festival_profiles fp
    LEFT JOIN festivals f ON f.id = fp.festival_id
    LEFT JOIN festival_profile_picks p ON p.profile_id = fp.id
  WHERE
    fp.user_id = $1
    AND fp.deleted_at IS NULL
  GROUP BY
    fp.id,
    f.name
  ORDER BY
    fp.created_at DESC
`,
        [userId],
      );
      return rows;
    },

    /** Admin user detail: the user's crews with member counts, newest membership first. */
    async detailCrews(userId: string) {
      const { rows } = await pool.query(
        `
  SELECT
    c.id,
    c.name,
    c.festival_id AS "festivalId",
    f.name AS "festivalName",
    cm.role,
    cm.joined_at AS "joinedAt",
    (
      SELECT
        COUNT(*)::int
      FROM
        crew_members x
      WHERE
        x.crew_id = c.id
    ) AS "memberCount"
  FROM
    crew_members cm
    JOIN crews c ON c.id = cm.crew_id
    LEFT JOIN festivals f ON f.id = c.festival_id
  WHERE
    cm.user_id = $1
  ORDER BY
    cm.joined_at DESC
`,
        [userId],
      );
      return rows;
    },

    /** Latest session access time for a user, or undefined when they never signed in. */
    async lastActiveAt(userId: string) {
      const { rows } = await pool.query('SELECT MAX(last_access) AS "lastActiveAt" FROM user_sessions WHERE user_id = $1', [
        userId,
      ]);
      return rows[0]?.lastActiveAt;
    },
  };

  return users;
}
