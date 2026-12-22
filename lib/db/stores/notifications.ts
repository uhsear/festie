import type { Pool } from 'pg';

// A session holds a push token while it exists. An unlinked row (an app that cannot register again at sign-in,
// see migration 134) is held by any session of its user.
const HELD = `EXISTS (
          SELECT 1 FROM user_sessions s
          WHERE s.user_id = device_tokens.user_id
            AND (device_tokens.session_token IS NULL OR s.token = device_tokens.session_token)
        )`;
// A token whose session only ran out still gets alerts, SOS included, but another account may claim it.
const LIVE = `(session_token IN ('expired', 'expired-unlinked') OR ${HELD})`;

export default function createNotificationsStore(pool: Pool, _utils: any) {
  const deviceTokens = {
    /** False when a session of another user holds the token; nothing is written then. */
    async register({ id, userId, token, platform, deviceName, localRemindersFestivalId, localRemindersCoversUntil, localRemindersPresent, sessionToken }: any) {
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

      const result = await pool.query(
        `
        INSERT INTO device_tokens (id, user_id, token, platform, device_name, created_at, last_used_at, expires_at, local_reminders_festival_id, local_reminders_covers_until, session_token)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $11, $12)
        ON CONFLICT(token) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          platform = EXCLUDED.platform,
          device_name = EXCLUDED.device_name,
          last_used_at = EXCLUDED.last_used_at,
          expires_at = EXCLUDED.expires_at,
          session_token = EXCLUDED.session_token,
          local_reminders_festival_id = CASE WHEN $10 OR device_tokens.user_id <> EXCLUDED.user_id THEN EXCLUDED.local_reminders_festival_id ELSE device_tokens.local_reminders_festival_id END,
          local_reminders_covers_until = CASE WHEN $10 OR device_tokens.user_id <> EXCLUDED.user_id THEN EXCLUDED.local_reminders_covers_until ELSE device_tokens.local_reminders_covers_until END
        WHERE device_tokens.user_id = EXCLUDED.user_id OR device_tokens.expires_at <= NOW() OR NOT ${HELD}
      `,
        [
          id,
          userId,
          token,
          platform || 'web',
          deviceName || null,
          now,
          now,
          expiresAt,
          localRemindersFestivalId ?? null,
          !!localRemindersPresent,
          localRemindersCoversUntil ?? null,
          sessionToken ?? null,
        ],
      );
      return result.rowCount !== 0;
    },

    /** The user whose session holds the token, which blocks other users from registering it. */
    async getTokenOwner(token: string) {
      const result = await pool.query(
        `SELECT user_id AS "userId" FROM device_tokens WHERE token = $1 AND (expires_at IS NULL OR expires_at > NOW()) AND ${HELD}`,
        [token],
      );
      return result.rows[0] || null;
    },

    async unregister(token: string, userId: string) {
      await pool.query('DELETE FROM device_tokens WHERE token = $1 AND user_id = $2', [token, userId]);
    },

    async listByUser(userId: string) {
      const result = await pool.query(
        `
        SELECT id, user_id AS "userId", token, platform, device_name AS "deviceName", created_at AS "createdAt", last_used_at AS "lastUsedAt",
          local_reminders_festival_id AS "localRemindersFestivalId", local_reminders_covers_until AS "localRemindersCoversUntil"
        FROM device_tokens
        WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > NOW()) AND ${LIVE}
        ORDER BY last_used_at DESC
      `,
        [userId],
      );
      return result.rows;
    },

    async listByUsers(userIds: string[]) {
      if (!userIds || userIds.length === 0) return [];
      const result = await pool.query(
        `
        SELECT id, user_id AS "userId", token, platform, device_name AS "deviceName", created_at AS "createdAt", last_used_at AS "lastUsedAt",
          local_reminders_festival_id AS "localRemindersFestivalId", local_reminders_covers_until AS "localRemindersCoversUntil"
        FROM device_tokens
        WHERE user_id = ANY($1) AND (expires_at IS NULL OR expires_at > NOW()) AND ${LIVE}
        ORDER BY user_id, last_used_at DESC
      `,
        [userIds],
      );
      return result.rows;
    },

    async deleteByUser(userId: string) {
      await pool.query('DELETE FROM device_tokens WHERE user_id = $1', [userId]);
    },

    async deleteStale(daysOld: any = 270) {
      const days = Math.max(1, Math.min(3650, Number.parseInt(daysOld, 10) || 270));
      await pool.query(`DELETE FROM device_tokens WHERE last_used_at < NOW() - make_interval(days => $1)`, [days]);
    },

    async deleteExpired() {
      const result = await pool.query(
        `DELETE FROM device_tokens WHERE expires_at < NOW() OR last_used_at < NOW() - INTERVAL '60 days' OR (session_token IS NOT NULL AND NOT ${LIVE})`,
      );
      return result.rowCount ?? 0;
    },
  };

  const PREFS_SELECT =
    'SELECT user_id AS "userId", crew_updates AS "crewUpdates", set_reminders AS "setReminders", schedule_changes AS "scheduleChanges", lineup_drops AS "lineupDrops", crew_reformed AS "crewReformed", wrap_ready AS "wrapReady", dnd_start AS "dndStart", dnd_end AS "dndEnd", dnd_time_zone AS "dndTimeZone", crew_meeting_points AS "crewMeetingPoints", crew_polls AS "crewPolls", crew_money AS "crewMoney", crew_rides AS "crewRides", crew_nudges AS "crewNudges", must_see_reminder_minutes AS "mustSeeReminderMinutes" FROM notification_preferences';

  // Shared by get and getMany so the single and batched reads cannot drift.
  function prefsFromRow(userId: string, row: any) {
    if (!row) {
      // No saved prefs → everything opted-in (mirrors DEFAULT 1 columns).
      return {
        userId,
        crewUpdates: 1,
        setReminders: 1,
        scheduleChanges: 1,
        lineupDrops: 1,
        crewReformed: 1,
        wrapReady: 1,
        crewMeetingPoints: 1,
        crewPolls: 1,
        crewMoney: 1,
        crewRides: 1,
        crewNudges: 1,
        mustSeeReminderMinutes: null,
        dndStart: null,
        dndEnd: null,
        dndTimeZone: null,
      };
    }
    // A row written before migration 048 (or 069, 100) has NULL for the newer columns;
    // treat NULL as opted-in (1), matching DEFAULT 1.
    return {
      ...row,
      lineupDrops: row.lineupDrops == null ? 1 : row.lineupDrops,
      crewReformed: row.crewReformed == null ? 1 : row.crewReformed,
      wrapReady: row.wrapReady == null ? 1 : row.wrapReady,
      crewMeetingPoints: row.crewMeetingPoints == null ? 1 : row.crewMeetingPoints,
      crewPolls: row.crewPolls == null ? 1 : row.crewPolls,
      crewMoney: row.crewMoney == null ? 1 : row.crewMoney,
      crewRides: row.crewRides == null ? 1 : row.crewRides,
      crewNudges: row.crewNudges == null ? 1 : row.crewNudges,
      mustSeeReminderMinutes: row.mustSeeReminderMinutes ?? null,
    };
  }

  const notificationPrefs = {
    async get(userId: string) {
      const result = await pool.query(`${PREFS_SELECT} WHERE user_id = $1`, [userId]);
      return prefsFromRow(userId, result.rows[0]);
    },

    /** Prefs for many users in one query; a user with no row gets the same defaults as get. */
    async getMany(userIds: string[]): Promise<Map<string, ReturnType<typeof prefsFromRow>>> {
      if (!userIds || userIds.length === 0) return new Map();
      const result = await pool.query(`${PREFS_SELECT} WHERE user_id = ANY($1)`, [userIds]);
      const rowsByUser = new Map(result.rows.map((row: any) => [row.userId, row]));
      return new Map(userIds.map((userId) => [userId, prefsFromRow(userId, rowsByUser.get(userId))]));
    },

    async upsert({
      userId,
      crewUpdates,
      setReminders,
      scheduleChanges,
      lineupDrops,
      crewReformed,
      wrapReady,
      dndStart,
      dndEnd,
      dndTimeZone,
      crewMeetingPoints,
      crewPolls,
      crewMoney,
      crewRides,
      crewNudges,
      mustSeeReminderMinutes,
    }: any) {
      await pool.query(
        `
        INSERT INTO notification_preferences (user_id, crew_updates, set_reminders, schedule_changes, lineup_drops, crew_reformed, wrap_ready, dnd_start, dnd_end, dnd_time_zone,
          crew_meeting_points, crew_polls, crew_money, crew_rides, crew_nudges, must_see_reminder_minutes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        ON CONFLICT(user_id) DO UPDATE SET
          crew_updates = EXCLUDED.crew_updates,
          set_reminders = EXCLUDED.set_reminders,
          schedule_changes = EXCLUDED.schedule_changes,
          lineup_drops = EXCLUDED.lineup_drops,
          crew_reformed = EXCLUDED.crew_reformed,
          wrap_ready = EXCLUDED.wrap_ready,
          dnd_start = EXCLUDED.dnd_start,
          dnd_end = EXCLUDED.dnd_end,
          dnd_time_zone = EXCLUDED.dnd_time_zone,
          crew_meeting_points = EXCLUDED.crew_meeting_points,
          crew_polls = EXCLUDED.crew_polls,
          crew_money = EXCLUDED.crew_money,
          crew_rides = EXCLUDED.crew_rides,
          crew_nudges = EXCLUDED.crew_nudges,
          must_see_reminder_minutes = EXCLUDED.must_see_reminder_minutes
      `,
        [
          userId,
          crewUpdates ? 1 : 0,
          setReminders ? 1 : 0,
          scheduleChanges ? 1 : 0,
          lineupDrops ? 1 : 0,
          crewReformed ? 1 : 0,
          wrapReady ? 1 : 0,
          dndStart || null,
          dndEnd || null,
          dndTimeZone || null,
          // An omitted crew key stays opted in, matching the column default.
          (crewMeetingPoints ?? true) ? 1 : 0,
          (crewPolls ?? true) ? 1 : 0,
          (crewMoney ?? true) ? 1 : 0,
          (crewRides ?? true) ? 1 : 0,
          (crewNudges ?? true) ? 1 : 0,
          mustSeeReminderMinutes ?? null,
        ],
      );
    },
  };

  const notificationLog = {
    async insert(entry: any) {
      await pool.query(
        `
        INSERT INTO
          notification_log (
            id,
            user_id,
            type,
            title,
            body,
            data_json,
            status,
            platform,
            error_message,
            created_at
          )
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
        -- A repeat inbox or email row for the same event hits uq_notification_log_event_key.
        ON CONFLICT DO NOTHING
      `,
        [
          entry.id,
          entry.userId,
          entry.type,
          entry.title,
          entry.body,
          entry.dataJson,
          entry.status,
          entry.platform,
          entry.errorMessage,
        ],
      );
    },

    /** `insert` for many rows in one statement, same columns and conflict rule. */
    async insertMany(entries: any[]) {
      if (!entries || entries.length === 0) return;
      await pool.query(
        `
        INSERT INTO
          notification_log (
            id,
            user_id,
            type,
            title,
            body,
            data_json,
            status,
            platform,
            error_message,
            created_at
          )
        SELECT
          id,
          user_id,
          type,
          title,
          body,
          data_json::jsonb,
          status,
          platform,
          error_message,
          NOW()
        FROM
          unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[]) AS e (
            id, user_id, type, title, body, data_json, status, platform, error_message
          )
        -- A repeat inbox or email row for the same event hits uq_notification_log_event_key.
        ON CONFLICT DO NOTHING
      `,
        [
          entries.map((e) => e.id),
          entries.map((e) => e.userId),
          entries.map((e) => e.type),
          entries.map((e) => e.title),
          entries.map((e) => e.body),
          entries.map((e) => e.dataJson),
          entries.map((e) => e.status),
          entries.map((e) => e.platform),
          entries.map((e) => e.errorMessage),
        ],
      );
    },

    // retention_cleanup() (migration 119) purges notification_log rows older than 90 days; the inbox reads the newest 50.
    async listInbox(userId: string, limit: number = 50) {
      // data holds only these four keys, so SOS coordinates in data_json are never returned.
      // festivalName comes from the festival the row names, so two festivals' rows tell apart.
      const result = await pool.query(
        `
        SELECT
          nl.id,
          nl.type,
          nl.title,
          nl.body,
          nl.created_at AS "createdAt",
          jsonb_strip_nulls(
            jsonb_build_object(
              'deepLink', nl.data_json ->> 'deepLink',
              'setId', nl.data_json ->> 'setId',
              'festivalId', nl.data_json ->> 'festivalId',
              'crewId', nl.data_json ->> 'crewId'
            )
          ) AS data,
          f.name AS "festivalName"
        FROM
          notification_log nl
          LEFT JOIN festivals f ON f.id = nl.data_json ->> 'festivalId'
        WHERE
          nl.user_id = $1
          AND nl.platform = 'inbox'
        ORDER BY
          nl.created_at DESC
        LIMIT
          $2
      `,
        [userId, limit],
      );
      return result.rows;
    },

    /**
     * Push budget: per user, the pushes counted in the last hour. Counts only
     * inbox rows that went on to the device step (status 'inbox'; 'held' rows
     * do not count), and skips the exempt types. Users with no row are absent.
     */
    async countRecentPushes(userIds: string[], exemptTypes: string[]): Promise<Map<string, number>> {
      if (!userIds || userIds.length === 0) return new Map();
      const result = await pool.query(
        `
  SELECT
    user_id AS "userId",
    COUNT(*)::int AS n
  FROM
    notification_log
  WHERE
    user_id = ANY ($1)
    AND platform = 'inbox'
    AND status = 'inbox'
    AND created_at > NOW() - INTERVAL '1 hour'
    AND type <> ALL ($2)
  GROUP BY
    user_id
`,
        [userIds, exemptTypes],
      );
      return new Map(result.rows.map((r: any) => [r.userId, r.n]));
    },

    async updateStatus(id: string, status: string) {
      await pool.query('UPDATE notification_log SET status = $1, delivered_at = NOW() WHERE id = $2', [status, id]);
    },

    /**
     * M3 dedup guard: has this user already been logged a notification of `type`
     * carrying `data_json.eventKey === eventKey`? Enforces once-per-event-per-user
     * for the re-engagement triggers (lineup_drop / crew_reformed / wrap_ready)
     * without a separate table. Returns true when a prior row exists (skip).
     */
    async existsForEvent(userId: string, type: string, eventKey: string) {
      const result = await pool.query(
        `SELECT 1 FROM notification_log
         WHERE user_id = $1 AND type = $2 AND data_json->>'eventKey' = $3
         LIMIT 1`,
        [userId, type, eventKey],
      );
      return result.rows.length > 0;
    },

    /**
     * Batched form of existsForEvent: given many user ids, return the SET of
     * those already logged a notification of `type` carrying
     * `data_json.eventKey === eventKey`. Lets the re-engagement fan-out do ONE
     * dedup query per event instead of one per recipient (N+1). Callers should
     * NOT swallow a throw here — a failed read must propagate so the worker
     * retries rather than fail-open and re-blast everyone.
     */
    async existsForEvents(userIds: string[], type: string, eventKey: string): Promise<Set<string>> {
      if (!userIds || userIds.length === 0) return new Set();
      const result = await pool.query(
        `SELECT DISTINCT user_id AS "userId" FROM notification_log
         WHERE user_id = ANY($1) AND type = $2 AND data_json->>'eventKey' = $3`,
        [userIds, type, eventKey],
      );
      return new Set(result.rows.map((r: any) => r.userId));
    },

    /** Re-engagement emails recorded in the last `hours` hours, for the daily email budget. */
    async countEmailsSince(hours: number): Promise<number> {
      const result = await pool.query(
        `
  SELECT
    COUNT(*)::int AS count
  FROM
    notification_log
  WHERE
    platform = 'email'
    AND created_at > NOW() - make_interval(hours => $1)
`,
        [hours],
      );
      return result.rows[0]?.count ?? 0;
    },
  };

  const notificationCounts = {
    async getByUser(userId: string) {
      const result = await pool.query(
        'SELECT user_id AS "userId", festival_id AS "festivalId", unread_updates AS "unreadUpdates" FROM notification_counts WHERE user_id = $1',
        [userId],
      );
      return result.rows;
    },

    /** Unread update totals across festivals, per user. Users with no row are absent. */
    async unreadTotals(userIds: string[]): Promise<Map<string, number>> {
      if (!userIds || userIds.length === 0) return new Map();
      const result = await pool.query(
        'SELECT user_id AS "userId", SUM(unread_updates)::int AS total FROM notification_counts WHERE user_id = ANY($1) GROUP BY user_id',
        [userIds],
      );
      return new Map(result.rows.map((r: any) => [r.userId, r.total]));
    },

    async increment(userId: string, festivalId: string, field: string) {
      const unreadUpdates = field === 'updates' ? 1 : 0;

      await pool.query(
        `
        INSERT INTO notification_counts (user_id, festival_id, unread_updates, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT(user_id, festival_id) DO UPDATE SET
          unread_updates = notification_counts.unread_updates + EXCLUDED.unread_updates,
          updated_at = NOW()
      `,
        [userId, festivalId, unreadUpdates],
      );
    },

    /** `increment` for many users in one statement. A repeated id counts once. */
    async incrementMany(userIds: string[], festivalId: string, field: string) {
      if (!userIds || userIds.length === 0) return;
      const unreadUpdates = field === 'updates' ? 1 : 0;
      await pool.query(
        `
        INSERT INTO
          notification_counts (user_id, festival_id, unread_updates, updated_at)
        SELECT DISTINCT
          u,
          $2::text,
          $3::int,
          NOW()
        FROM
          unnest($1::text[]) AS u
        ORDER BY
          u
        ON CONFLICT (user_id, festival_id) DO UPDATE
        SET
          unread_updates = notification_counts.unread_updates + EXCLUDED.unread_updates,
          updated_at = NOW()
      `,
        [userIds, festivalId, unreadUpdates],
      );
    },

    async reset(userId: string, festivalId: string) {
      await pool.query(
        'UPDATE notification_counts SET unread_updates = 0, updated_at = NOW() WHERE user_id = $1 AND festival_id = $2',
        [userId, festivalId],
      );
    },

    async resetAll(userId: string) {
      await pool.query('UPDATE notification_counts SET unread_updates = 0, updated_at = NOW() WHERE user_id = $1', [
        userId,
      ]);
    },
  };

  return { deviceTokens, notificationPrefs, notificationLog, notificationCounts };
}
