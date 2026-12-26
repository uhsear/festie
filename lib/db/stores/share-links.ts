import { randomBytes } from 'crypto';
import type { Pool } from 'pg';
import { sortFestivalsForPicker } from '../../../packages/shared/src/utils/festivalTime';
import { withTransaction } from '../connection';

interface PublicPageRow {
  profileId: string;
  festivalId: string;
  name: string;
  timeZone: string | null;
  startDate: string | null;
  endDate: string | null;
}

/**
 * Revocable picks links. A profile's link is /s/<share_token>. A raw profile id
 * never resolves: every attendee can read other attendees' ids, so it is not a secret.
 */
export function createShareLinksStore(pool: Pool) {
  return {
    async getOrCreateToken(profileId: string): Promise<string | null> {
      // One statement, so two parallel callers cannot mint two tokens.
      const { rows } = await pool.query(
        `
  UPDATE festival_profiles
  SET
    share_token = COALESCE(share_token, $2)
  WHERE
    id = $1
    AND deleted_at IS NULL
  RETURNING
    share_token
`,
        [profileId, randomBytes(16).toString('base64url')],
      );
      return rows[0]?.share_token ?? null;
    },

    async findProfileId(shareId: string): Promise<string | null> {
      const { rows } = await pool.query(
        `
  SELECT
    fp.id
  FROM
    festival_profiles fp
  WHERE
    fp.share_token = $1
    AND fp.deleted_at IS NULL
    AND fp.user_id IS NOT NULL
  LIMIT
    1
`,
        [shareId],
      );
      return rows[0]?.id ?? null;
    },

    /**
     * The profile the public schedule page shows: the festival that is on now, else the next one, else one without
     * dates, else the last that ended. The order of the festival picker, so joining a finished festival changes nothing.
     */
    async newestProfile(
      userId: string,
    ): Promise<{ profileId: string; festivalId: string; festivalName: string } | null> {
      const { rows } = await pool.query(
        `
  SELECT
    fp.id AS "profileId",
    f.id AS "festivalId",
    f.name,
    f.time_zone AS "timeZone",
    (SELECT MIN(d.date) FROM festival_days d WHERE d.festival_id = f.id) AS "startDate",
    (SELECT MAX(d.date) FROM festival_days d WHERE d.festival_id = f.id) AS "endDate"
  FROM
    festival_profiles fp
    JOIN festivals f ON f.id = fp.festival_id
  WHERE
    fp.user_id = $1
    AND fp.deleted_at IS NULL
    AND f.deleted_at IS NULL
`,
        [userId],
      );
      const [first] = sortFestivalsForPicker(rows as PublicPageRow[]);
      return first ? { profileId: first.profileId, festivalId: first.festivalId, festivalName: first.name } : null;
    },

    async getStatus(
      userId: string,
    ): Promise<{
      publicSchedule: boolean;
      sharePicksDiscord: boolean;
      sharePicksDiscordAt: string | null;
      sharePicksDiscordCopyVersion: string | null;
      linksResetAt: string | null;
    } | null> {
      const { rows } = await pool.query(
        `
  SELECT
    public_schedule,
    share_picks_discord,
    share_picks_discord_at,
    share_picks_discord_copy_version,
    share_links_reset_at
  FROM
    users
  WHERE
    id = $1
`,
        [userId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        publicSchedule: row.public_schedule === true,
        sharePicksDiscord: row.share_picks_discord === true,
        sharePicksDiscordAt: row.share_picks_discord_at ? new Date(row.share_picks_discord_at).toISOString() : null,
        sharePicksDiscordCopyVersion: row.share_picks_discord_copy_version ?? null,
        linksResetAt: row.share_links_reset_at ? new Date(row.share_links_reset_at).toISOString() : null,
      };
    },

    /** Kills every picks link and calendar feed the user sent. Returns the ISO reset time. */
    async resetForUser(userId: string): Promise<string> {
      return withTransaction(pool, async (client) => {
        await client.query('UPDATE festival_profiles SET share_token = NULL WHERE user_id = $1', [userId]);
        const { rows } = await client.query(
          'UPDATE users SET share_links_reset_at = NOW() WHERE id = $1 RETURNING share_links_reset_at',
          [userId],
        );
        await client.query('DELETE FROM calendar_tokens WHERE user_id = $1', [userId]);
        if (!rows[0]) throw new Error('user not found');
        return new Date(rows[0].share_links_reset_at).toISOString();
      });
    },
  };
}
