import type { Pool } from 'pg';
import { takePage } from '../../pagination';
import { notBlockedBy } from './moderation';
import { aggregateCrewWrap } from './ratings-crew-wrap.js';
import type { CrewHighRating, CrewMemberCount, CrewWrap, CrewWrapExpense, CrewWrapMember } from './ratings-crew-wrap.js';
import { crewNameSql } from '../../helpers/crew-name';

// One row per performer of the set `s` (key = artist id, else lower-cased name).
// jsonb_typeof guards a null or scalar `artists`: jsonb_array_elements raises on
// a scalar. array_agg over zero names is NULL, so COALESCE falls back to the
// headline artist.
const PERFORMERS_LATERAL = `
  CROSS JOIN LATERAL (
    SELECT COALESCE(NULLIF(btrim(p->>'id'), ''), lower(btrim(p->>'name'))) AS key,
           btrim(p->>'name') AS name
    FROM unnest(COALESCE(
      (SELECT array_agg(e)
         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.artists) = 'array' THEN s.artists ELSE '[]'::jsonb END) e
        WHERE jsonb_typeof(e) = 'object' AND btrim(COALESCE(e->>'name', '')) <> ''),
      ARRAY[jsonb_build_object('name', s.artist)]
    )) AS p
    WHERE btrim(COALESCE(p->>'name', '')) <> ''
  ) n`;

// Hours of one set (alias s). Wraps past midnight, so 23:00 to 01:00 is 2, not -22.
const SET_HOURS_EXPR = `
  CASE WHEN s.start_time IS NOT NULL AND s.end_time IS NOT NULL
  THEN MOD((EXTRACT(EPOCH FROM (s.end_time::time - s.start_time::time)) / 3600.0 + 24)::numeric, 24)
  ELSE 0 END`;

// CTEs for user $1. `rated` holds their rated sets. `counted` holds the sets behind days, hours and
// stages: in a festival where they have any caught row, the sets marked caught = true, otherwise the
// rated sets, so festivals from before caught marks existed keep their numbers. getWrapStats and
// getLifetimeStats both use it so their figures agree.
const countedSetsCte = (festivalFilter = '') => `
  rated AS (
    SELECT r.rating, s.festival_id, s.stage_id, s.day_index, ${SET_HOURS_EXPR} AS hours
    FROM set_ratings r
    JOIN festival_sets s ON s.id = r.set_id
    WHERE r.user_id = $1 ${festivalFilter}
  ),
  marks AS (
    SELECT c.caught, s.festival_id, s.stage_id, s.day_index, ${SET_HOURS_EXPR} AS hours
    FROM set_caught c
    JOIN festival_sets s ON s.id = c.set_id
    WHERE c.user_id = $1 ${festivalFilter}
  ),
  counted AS (
    SELECT festival_id, stage_id, day_index, hours FROM marks WHERE caught
    UNION ALL
    SELECT festival_id, stage_id, day_index, hours FROM rated
    WHERE NOT EXISTS (SELECT 1 FROM marks m WHERE m.festival_id = rated.festival_id)
  )`;

export function createRatingsStore(pool: Pool) {
  return {
    /** A null note keeps the stored note; '' clears it. A first rating stores ''. */
    async upsert(userId: string, setId: string, rating: number, note: string | null = null) {
      const result = await pool.query(
        `
        INSERT INTO set_ratings (user_id, set_id, rating, note, updated_at)
        VALUES ($1, $2, $3, COALESCE($4, ''), NOW())
        ON CONFLICT (user_id, set_id) DO UPDATE SET
          rating = EXCLUDED.rating,
          note = CASE WHEN $4::text IS NULL THEN set_ratings.note ELSE EXCLUDED.note END,
          updated_at = NOW()
        RETURNING id, user_id AS "userId", set_id AS "setId", rating, note, created_at AS "createdAt", updated_at AS "updatedAt"
      `,
        [userId, setId, rating, note],
      );
      return result.rows[0];
    },

    // '06:00' is FESTIVAL_DAY_START_HOUR: an earlier start belongs to the end of that festival day.
    async getByUser(userId: string, festivalId: string) {
      const result = await pool.query(
        `
        SELECT
          r.id,
          r.set_id AS "setId",
          r.rating,
          r.note,
          r.created_at AS "createdAt",
          r.updated_at AS "updatedAt",
          s.artist,
          s.stage_id AS "stageId",
          st.name AS "stageName",
          s.start_time AS "startTime",
          s.end_time AS "endTime",
          s.day_index AS "dayIndex"
        FROM
          set_ratings r
          JOIN festival_sets s ON s.id = r.set_id
          LEFT JOIN festival_stages st ON st.festival_id = s.festival_id
          AND st.id = s.stage_id
        WHERE
          r.user_id = $1
          AND s.festival_id = $2
        ORDER BY
          r.rating DESC,
          s.day_index,
          (s.start_time < '06:00'),
          s.start_time
      `,
        [userId, festivalId],
      );
      return result.rows;
    },

    async getByFestival(festivalId: string, { cursor, limit = 50 }: any = {}) {
      const params: any[] = [festivalId, limit + 1];
      let having = '';
      if (cursor) {
        having = 'HAVING r.set_id > $3';
        params.push(cursor);
      }
      const result = await pool.query(
        `
        SELECT r.set_id AS "setId",
               COUNT(*)::int AS "totalRatings",
               ROUND(AVG(r.rating), 1)::float AS "avgRating"
        FROM set_ratings r
        JOIN festival_sets s ON s.id = r.set_id
        WHERE s.festival_id = $1
        GROUP BY r.set_id
        ${having}
        ORDER BY r.set_id ASC
        LIMIT $2
      `,
        params,
      );
      return takePage(result.rows, limit, (r) => r.setId);
    },

    async getCrewRatings(crewId: string, festivalId: string, { cursor, limit = 50, viewerId }: any = {}) {
      // No note: a rating note is private to its author, so crewmates never get it.
      const params: any[] = [crewId, festivalId, limit + 1];
      let cursorClause = '';
      if (cursor) {
        cursorClause = 'AND r.id > $4';
        params.push(cursor);
      }
      let blockClause = '';
      if (viewerId) {
        params.push(viewerId);
        blockClause = `AND ${notBlockedBy('r.user_id', `$${params.length}`)}`;
      }
      const result = await pool.query(
        `
        SELECT r.id, r.set_id AS "setId", r.user_id AS "userId", r.rating,
               ${crewNameSql('u')} AS username, s.artist
        FROM set_ratings r
        JOIN festival_sets s ON s.id = r.set_id
        JOIN crew_members cm ON cm.user_id = r.user_id AND cm.crew_id = $1
        JOIN crews c ON c.id = cm.crew_id AND c.festival_id = s.festival_id
        JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
        WHERE s.festival_id = $2
        ${cursorClause}
        ${blockClause}
        ORDER BY r.id ASC
        LIMIT $3
      `,
        params,
      );
      return takePage(result.rows, limit, (r) => r.id);
    },

    /**
     * Crew-aware wrap superlatives (M3). Read-model only — no migration.
     *
     * Aggregates in SQL where practical:
     *   - crew roster (id + display name) in one query
     *   - every member's ≥4★ rating for this festival in one query (NOT paged
     *     in JS — the pairwise overlap needs the full high-rated set, which is
     *     bounded by crew-size × sets-rated and small in practice)
     * then folds the superlative math (overlap matrix, sets-seen-together,
     * per-member top-3) in `aggregateCrewWrap`.
     *
     * Expense aggregates (totalSplit / biggestSpender) come from the expense
     * rows the caller passes (the route passes expenses.getByCrew). Only
     * spending counts: planned rows and settle-up payments are skipped. The
     * list defaults to empty so the wrap degrades gracefully with no expenses.
     *
     * Only returns data about crew members the requester can already see — the
     * route gates on crews.getMember before calling this, and we never expose
     * anything beyond names + this festival's high ratings.
     *
     * With `viewerId`, members that viewer blocked are left out, except from
     * memberCount and the expense figures: a block hides neither.
     */
    async getCrewWrap(
      crewId: string,
      festivalId: string,
      {
        expenses = [],
        viewerId,
      }: {
        expenses?: CrewWrapExpense[];
        viewerId?: string;
      } = {},
    ): Promise<CrewWrap> {
      const [memberRes, ratingRes, countRes] = await Promise.all([
        // Roster: prefer display name, fall back to username. deleted users
        // are excluded so a removed account doesn't leak a stale row.
        pool.query(
          `
          SELECT
            cm.user_id AS "userId",
            ${crewNameSql('u')} AS "name"
            ${viewerId ? `, ${notBlockedBy('cm.user_id', '$2')} AS "visible"` : ''}
          FROM
            crew_members cm
            JOIN users u ON u.id = cm.user_id
            AND u.deleted_at IS NULL
          WHERE
            cm.crew_id = $1
          ORDER BY
            "name" ASC
        `,
          viewerId ? [crewId, viewerId] : [crewId],
        ),
        // Every crew member's ≥4★ rating for this festival, scoped via the
        // crew_members join so non-members can never appear.
        pool.query(
          `
          SELECT
            r.user_id AS "userId",
            r.set_id AS "setId",
            s.artist,
            r.rating
          FROM
            set_ratings r
            JOIN festival_sets s ON s.id = r.set_id
            JOIN crew_members cm ON cm.user_id = r.user_id
            AND cm.crew_id = $1
            JOIN crews c ON c.id = cm.crew_id AND c.festival_id = s.festival_id
            JOIN users u ON u.id = r.user_id
            AND u.deleted_at IS NULL
          WHERE
            s.festival_id = $2
            AND r.rating >= 4
            ${viewerId ? `AND ${notBlockedBy('r.user_id', '$3')}` : ''}
        `,
          viewerId ? [crewId, festivalId, viewerId] : [crewId, festivalId],
        ),
        // Per-member counts behind the crew awards: picks, must-picks, 4+ ratings and crew posts,
        // all things the crew already sees. The crews join ties the crew to this festival, so a
        // mismatched pair gives no counts. Picks count distinct sets through the member's
        // profile for this festival. A packing claim counts only while it is held.
        pool.query(
          `
          WITH
            m AS (
              SELECT cm.user_id
              FROM crew_members cm
                JOIN crews c ON c.id = cm.crew_id AND c.id = $1 AND c.festival_id = $2
                JOIN users u ON u.id = cm.user_id AND u.deleted_at IS NULL
              ${viewerId ? `WHERE ${notBlockedBy('cm.user_id', '$3')}` : ''}
            ),
            pk AS (
              SELECT fp.user_id, fpp.set_id, fpp.priority
              FROM festival_profiles fp
                JOIN m ON m.user_id = fp.user_id
                JOIN festival_profile_picks fpp ON fpp.profile_id = fp.id
              WHERE fp.festival_id = $2 AND fp.deleted_at IS NULL
            )
          SELECT user_id AS "userId", 'most_must_sees' AS kind, COUNT(DISTINCT set_id)::int AS count
            FROM pk WHERE priority = 'must' GROUP BY user_id
          UNION ALL
          SELECT user_id, 'most_picks', COUNT(DISTINCT set_id)::int FROM pk GROUP BY user_id
          UNION ALL
          SELECT r.user_id, 'most_loved', COUNT(DISTINCT r.set_id)::int
            FROM set_ratings r JOIN m ON m.user_id = r.user_id
              JOIN festival_sets s ON s.id = r.set_id AND s.festival_id = $2
            WHERE r.rating >= 4 GROUP BY r.user_id
          UNION ALL
          SELECT mp.created_by, 'meeting_points', COUNT(*)::int
            FROM crew_meeting_points mp JOIN m ON m.user_id = mp.created_by
            WHERE mp.crew_id = $1 GROUP BY mp.created_by
          UNION ALL
          SELECT p.created_by, 'polls', COUNT(*)::int
            FROM crew_polls p JOIN m ON m.user_id = p.created_by
            WHERE p.crew_id = $1 GROUP BY p.created_by
          UNION ALL
          SELECT pi.brought_by, 'packing', COUNT(*)::int
            FROM crew_packing_items pi JOIN m ON m.user_id = pi.brought_by
            WHERE pi.crew_id = $1 AND pi.claimed GROUP BY pi.brought_by
          UNION ALL
          SELECT ro.created_by, 'rides', COUNT(*)::int
            FROM crew_ride_offers ro JOIN m ON m.user_id = ro.created_by
            WHERE ro.crew_id = $1 GROUP BY ro.created_by
        `,
          viewerId ? [crewId, festivalId, viewerId] : [crewId, festivalId],
        ),
      ]);

      // The full roster goes in, so memberCount and the spender's display name stay right.
      const wrap = aggregateCrewWrap(
        crewId,
        festivalId,
        memberRes.rows as CrewWrapMember[],
        ratingRes.rows as CrewHighRating[],
        expenses,
        countRes.rows as CrewMemberCount[],
      );
      if (!viewerId) return wrap;
      const visible = new Set(memberRes.rows.filter((m) => m.visible).map((m) => m.userId));
      return {
        ...wrap,
        members: wrap.members.filter((m) => visible.has(m.userId)).map(({ userId, name }) => ({ userId, name })),
        perMember: wrap.perMember.filter((m) => visible.has(m.userId)),
      };
    },

    async delete(userId: string, setId: string) {
      await pool.query('DELETE FROM set_ratings WHERE user_id = $1 AND set_id = $2', [userId, setId]);
    },

    /**
     * Cross-festival year-over-year history (M3). Un-festival-scoped: drops the
     * `s.festival_id = $2` filter that getWrapStats / getByUser apply, so it
     * scans every set the user has ever rated (kept fast by the
     * `set_ratings(user_id)` index added in migration 044).
     *
     * Returns four slices:
     *   - totals: lifetime aggregates across ALL festivals. Days, hours and
     *     stages count the same sets as getWrapStats (countedSetsCte), here and
     *     in byFestival. Only festivals with a rating are included.
     *   - byFestival: one row per festival (a per-year breakdown), newest first,
     *     carrying the festival name + its date span (MIN/MAX of festival_days,
     *     which is the only date source — `festivals` has no start/end columns).
     *   - topArtists: the user's highest-loved artists across every festival.
     *   - seenMost: artists the user saw at 2 or more festivals, max 10,
     *     festivals desc then artist asc. A set counts as seen when it is marked
     *     caught = true, or rated and not marked caught = false; a pick alone
     *     never counts. Each named element of festival_sets.artists counts
     *     (B2B), else festival_sets.artist. Names group case-insensitively after
     *     trimming and show MIN(name); a festival counts once per artist.
     *
     * Soft-deleted festivals and users are excluded (deleted_at IS NULL),
     * matching the filters sibling queries (getCrewWrap roster, the rate-set
     * existence check) apply. Empty input (zero ratings) yields clean zeroed
     * totals + empty arrays — never a 500.
     */
    async getLifetimeStats(userId: string) {
      // One client for all four queries, run in sequence: a History load holds one pool slot, not four.
      const client = await pool.connect();
      let totalsRes, byFestivalRes, topArtistsRes, seenMostRes;
      try {
        // Lifetime totals across every (non-deleted) festival the user rated in.
        totalsRes = await client.query(
          `
          WITH ${countedSetsCte()},
          live AS (
            SELECT r.festival_id, r.rating
            FROM rated r
            JOIN festivals f ON f.id = r.festival_id AND f.deleted_at IS NULL
          ),
          shown AS (
            SELECT stage_id, day_index, hours FROM counted
            WHERE festival_id IN (SELECT festival_id FROM live)
          )
          SELECT
            (SELECT COUNT(*)::int FROM live) AS "totalRated",
            (SELECT ROUND(AVG(rating), 1)::float FROM live) AS "avgRating",
            (SELECT COUNT(DISTINCT festival_id)::int FROM live) AS "festivalsAttended",
            (SELECT COUNT(DISTINCT stage_id)::int FROM shown) AS "stagesVisited",
            (SELECT COUNT(DISTINCT day_index)::int FROM shown) AS "daysAttended",
            (SELECT COALESCE(SUM(hours), 0)::float FROM shown) AS "totalHours"
        `,
          [userId],
        );
        // Per-festival (per-year) breakdown, newest span first. Dates come from
        // festival_days (the only date source); a festival with no days sorts
        // last via NULLS LAST.
        byFestivalRes = await client.query(
          `
          WITH ${countedSetsCte()}
          SELECT
            f.id AS "festivalId",
            f.name AS "festivalName",
            (SELECT MIN(d.date) FROM festival_days d WHERE d.festival_id = f.id) AS "startDate",
            (SELECT MAX(d.date) FROM festival_days d WHERE d.festival_id = f.id) AS "endDate",
            COUNT(*)::int AS "totalRated",
            ROUND(AVG(r.rating), 1)::float AS "avgRating",
            (SELECT COUNT(DISTINCT c.stage_id)::int FROM counted c WHERE c.festival_id = f.id) AS "stagesVisited",
            (SELECT COUNT(DISTINCT c.day_index)::int FROM counted c WHERE c.festival_id = f.id) AS "daysAttended",
            (SELECT COALESCE(SUM(c.hours), 0)::float FROM counted c WHERE c.festival_id = f.id) AS "totalHours"
          FROM rated r
          JOIN festivals f ON f.id = r.festival_id AND f.deleted_at IS NULL
          GROUP BY f.id, f.name
          ORDER BY "startDate" DESC NULLS LAST, f.name ASC
        `,
          [userId],
        );
        // Top artists across ALL festivals — by best rating, then how many times
        // loved. Capped for display. A b2b set counts once per performer, and
        // performers group by id (name when no id).
        topArtistsRes = await client.query(
          `
          WITH rated AS (
            SELECT n.key, n.name, r.rating
            FROM set_ratings r
            JOIN festival_sets s ON s.id = r.set_id
            JOIN festivals f ON f.id = s.festival_id AND f.deleted_at IS NULL
            ${PERFORMERS_LATERAL}
            WHERE r.user_id = $1
          )
          SELECT
            MIN(name) AS "artist",
            COUNT(*)::int AS "timesRated",
            MAX(rating)::int AS "bestRating",
            ROUND(AVG(rating), 1)::float AS "avgRating"
          FROM rated
          GROUP BY key
          ORDER BY "bestRating" DESC, "timesRated" DESC, MIN(name) ASC
          LIMIT 10
        `,
          [userId],
        );
        // Artists seen at 2+ festivals. Groups by lower-cased name, not id: the
        // artist-id backfill is incomplete, so one performer can have an id at
        // one festival and none at another, and an id/name split would drop them.
        seenMostRes = await client.query(
          `
          WITH seen AS (
            SELECT c.set_id FROM set_caught c WHERE c.user_id = $1 AND c.caught
            UNION
            SELECT r.set_id FROM set_ratings r
            WHERE r.user_id = $1
              AND NOT EXISTS (SELECT 1 FROM set_caught c2 WHERE c2.user_id = $1 AND c2.set_id = r.set_id AND NOT c2.caught)
          ),
          names AS (
            SELECT s.festival_id, n.key, n.name
            FROM seen
            JOIN festival_sets s ON s.id = seen.set_id
            JOIN festivals f ON f.id = s.festival_id AND f.deleted_at IS NULL
            ${PERFORMERS_LATERAL}
          )
          SELECT MIN(name) AS "artist", COUNT(DISTINCT festival_id)::int AS "festivals"
          FROM names
          GROUP BY lower(name)
          HAVING COUNT(DISTINCT festival_id) >= 2
          ORDER BY "festivals" DESC, MIN(name) ASC
          LIMIT 10
        `,
          [userId],
        );
      } finally {
        client.release();
      }

      const totals = totalsRes.rows[0] || {};
      return {
        totals: {
          totalRated: totals.totalRated ?? 0,
          avgRating: totals.avgRating ?? 0,
          festivalsAttended: totals.festivalsAttended ?? 0,
          stagesVisited: totals.stagesVisited ?? 0,
          daysAttended: totals.daysAttended ?? 0,
          totalHours: totals.totalHours ?? 0,
        },
        byFestival: byFestivalRes.rows,
        topArtists: topArtistsRes.rows,
        seenMost: seenMostRes.rows,
      };
    },

    /**
     * Distinct festivals the user has a footprint in — either a rating or a
     * festival profile — newest first. Used by the History surface to list
     * everywhere the user has been, even festivals where they rated nothing.
     * Soft-deleted festivals/profiles are excluded.
     */
    async getAttendedFestivals(userId: string) {
      const result = await pool.query(
        `
        SELECT
          f.id AS "festivalId",
          f.name AS "festivalName",
          (SELECT MIN(d.date) FROM festival_days d WHERE d.festival_id = f.id) AS "startDate",
          (SELECT MAX(d.date) FROM festival_days d WHERE d.festival_id = f.id) AS "endDate"
        FROM festivals f
        WHERE f.deleted_at IS NULL
          AND (
            EXISTS (
              SELECT 1
              FROM set_ratings r
              JOIN festival_sets s ON s.id = r.set_id
              WHERE r.user_id = $1 AND s.festival_id = f.id
            )
            OR EXISTS (
              SELECT 1
              FROM festival_profiles p
              WHERE p.user_id = $1 AND p.festival_id = f.id AND p.deleted_at IS NULL
            )
          )
        ORDER BY "startDate" DESC NULLS LAST, f.name ASC
      `,
        [userId],
      );
      return result.rows;
    },

    /** Days, hours and stages follow countedSetsCte; totalRated and avgRating count rated sets. */
    async getWrapStats(userId: string, festivalId: string) {
      const result = await pool.query(
        `
        WITH ${countedSetsCte('AND s.festival_id = $2')}
        SELECT
          (SELECT COUNT(*)::int FROM rated) AS "totalRated",
          (SELECT ROUND(AVG(rating), 1)::float FROM rated) AS "avgRating",
          (SELECT COUNT(DISTINCT stage_id)::int FROM counted) AS "stagesVisited",
          (SELECT COUNT(DISTINCT day_index)::int FROM counted) AS "daysAttended",
          (SELECT COALESCE(SUM(hours), 0)::float FROM counted) AS "totalHours"
      `,
        [userId, festivalId],
      );
      return result.rows[0] || { totalRated: 0, avgRating: 0, stagesVisited: 0, daysAttended: 0, totalHours: 0 };
    },

    /** caught null deletes the mark (back to unknown). */
    async setCaught(userId: string, setId: string, caught: boolean | null) {
      if (caught === null) {
        await pool.query('DELETE FROM set_caught WHERE user_id = $1 AND set_id = $2', [userId, setId]);
        return { setId, caught: null };
      }
      const result = await pool.query(
        `
        INSERT INTO set_caught (user_id, set_id, caught, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (user_id, set_id) DO UPDATE SET caught = EXCLUDED.caught, updated_at = NOW()
        RETURNING set_id AS "setId", caught
      `,
        [userId, setId, caught],
      );
      return result.rows[0];
    },

    /**
     * Every set the user picked in this festival, with their rating and caught
     * mark. crewAlso counts the other non-deleted members of crewId who picked
     * the same set; it is null when crewId is null. No other member's name or
     * id leaves this query.
     */
    async getPlannedForWrap(userId: string, festivalId: string, crewId: string | null) {
      const result = await pool.query(
        `
        SELECT
          s.id AS "setId",
          s.artist,
          s.stage_id AS "stageId",
          st.name AS "stageName",
          s.day_index AS "dayIndex",
          s.start_time AS "startTime",
          s.end_time AS "endTime",
          pp.priority,
          r.rating,
          r.note,
          c.caught,
          CASE WHEN $3::text IS NULL THEN NULL ELSE (
            SELECT COUNT(DISTINCT p2.user_id)::int
            FROM festival_profile_picks pp2
            JOIN festival_profiles p2 ON p2.id = pp2.profile_id
              AND p2.deleted_at IS NULL
              AND p2.festival_id = $2
            JOIN crew_members cm ON cm.user_id = p2.user_id AND cm.crew_id = $3
            JOIN users u ON u.id = p2.user_id AND u.deleted_at IS NULL
            WHERE pp2.set_id = s.id AND p2.user_id <> $1
          ) END AS "crewAlso"
        FROM festival_profiles p
        JOIN festival_profile_picks pp ON pp.profile_id = p.id
        JOIN festival_sets s ON s.id = pp.set_id AND s.festival_id = $2
        LEFT JOIN festival_stages st ON st.festival_id = s.festival_id AND st.id = s.stage_id
        LEFT JOIN set_ratings r ON r.user_id = $1 AND r.set_id = s.id
        LEFT JOIN set_caught c ON c.user_id = $1 AND c.set_id = s.id
        WHERE p.user_id = $1 AND p.festival_id = $2 AND p.deleted_at IS NULL
        ORDER BY s.day_index NULLS LAST, s.start_time NULLS LAST
      `,
        [userId, festivalId, crewId],
      );
      return result.rows;
    },

    /**
     * Sets in this festival that the requester marked caught = true and did
     * not pick, with their own rating. Returns only the requester's own marks.
     * The NOT EXISTS mirrors getPlannedForWrap's join, so a set is in one list.
     */
    async getCaughtExtraForWrap(userId: string, festivalId: string) {
      const result = await pool.query(
        `
        SELECT s.id AS "setId", s.artist, s.stage_id AS "stageId", st.name AS "stageName",
               s.day_index AS "dayIndex", s.start_time AS "startTime", s.end_time AS "endTime",
               r.rating, r.note, c.caught
        FROM set_caught c
        JOIN festival_sets s ON s.id = c.set_id AND s.festival_id = $2
        LEFT JOIN festival_stages st ON st.festival_id = s.festival_id AND st.id = s.stage_id
        LEFT JOIN set_ratings r ON r.user_id = $1 AND r.set_id = s.id
        WHERE c.user_id = $1 AND c.caught
          AND NOT EXISTS (
            SELECT 1 FROM festival_profiles p
            JOIN festival_profile_picks pp ON pp.profile_id = p.id
            WHERE p.user_id = $1 AND p.festival_id = $2 AND p.deleted_at IS NULL AND pp.set_id = s.id
          )
        ORDER BY s.day_index NULLS LAST, s.start_time NULLS LAST
      `,
        [userId, festivalId],
      );
      return result.rows;
    },

    /** Festival name, zone and days ordered by day_index, or null when missing or deleted. */
    async getWrapFestival(festivalId: string) {
      const [festivalRes, daysRes] = await Promise.all([
        pool.query('SELECT id, name, time_zone FROM festivals WHERE id = $1 AND deleted_at IS NULL', [festivalId]),
        pool.query('SELECT label, date FROM festival_days WHERE festival_id = $1 ORDER BY day_index', [festivalId]),
      ]);
      const festival = festivalRes.rows[0];
      if (!festival) return null;
      return {
        id: festival.id,
        name: festival.name,
        timeZone: festival.time_zone ?? null,
        days: daysRes.rows.map((d: { label: string | null; date: string | null }) => ({
          date: d.date,
          label: d.label ?? null,
        })),
      };
    },
  };
}
