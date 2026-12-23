// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Reminder Scheduler  Background job that fires FCM push notifications
 * for upcoming sets with active reminders.
 *
 * Runs every 60s. For each active festival, queries profiles with non-empty
 * reminders_json, computes fire times, checks prefs/dedup, and hands each to send(), which holds the push in quiet hours but still writes the inbox row.
 *
 * Leader election: PM2 cluster runs 4 workers. Only the worker with
 * NODE_APP_INSTANCE === '0' runs the scheduler to prevent duplicate
 * notifications (4x fan-out). Other workers return a no-op start/stop.
 */

import { isLeader } from './process-role.js';
import { appLink } from './notifications/links.js';
import { formatClock12 } from './time-zone.js';
import { resolveFestivalTimeZone } from '../packages/shared/src/utils/festivalTime';
import { effectiveReminders } from '../packages/shared/src/utils/reminderSchedule';
import { getSetTimeBounds } from '../packages/shared/src/utils/setStatus';

// Sends in flight at once. Each is a few short queries plus the provider call, so this stays at PG_POOL_MAX (20).
const REMINDER_SEND_CONCURRENCY = 20;

// Consecutive failed ticks before a transient pool-connect failure logs at error.
const CONNECT_FAILURES_BEFORE_ERROR = 3;
// A tick after a failed one or a restart reaches back at most this far, so a stale outage cannot replay old reminders.
// A fixed time, not a tick count: shortening the tick interval must not shorten the outage a reminder survives.
const MAX_CATCH_UP_MS = 180_000;

// A set that shifts by this much or less after its reminder fired gets no second one: two so close together are noise.
const MOVED_SET_TOLERANCE_MS = 5 * 60_000;

// pg-pool's connectionTimeoutMillis message, or a refused/reset socket. Kept narrow on purpose.
function isTransientConnectError(err: any): boolean {
  return (
    err?.message === 'timeout exceeded when trying to connect' || err?.code === 'ECONNREFUSED' || err?.code === 'ECONNRESET'
  );
}

// Mirrors reminderTitle in packages/mobile/hooks/useLocalReminders.ts (the server does not import
// from packages/mobile); tests/reminder-title-parity.test.ts guards drift.
function reminderPushTitle(artistName: string, minutesBefore: number): string {
  if (minutesBefore <= 0) return `${artistName} starts now`;
  return `${artistName} in ${minutesBefore === 60 ? '1 hour' : `${minutesBefore} min`}`;
}

function createReminderScheduler({ pool, notificationService, log, config }: any) {
  // ── Leader election (PM2 cluster) ──────────────────────────────────────────
  // PM2 sets NODE_APP_INSTANCE to '0'..'3' in cluster mode. Only instance 0
  // runs the scheduler; other workers return a no-op start/stop so the tick
  // fires exactly once per cycle instead of 4x.
  if (!isLeader()) {
    log.info('reminder-scheduler: not leader (instance !== 0), skipping scheduler start', {
      instance: process.env.NODE_APP_INSTANCE,
    });
    return {
      start: () => {},
      stop: () => {},
      tick: async () => {},
      _timer: () => null,
    };
  }

  // In-memory dedup by `${userId}:${setId}`. `fireAt` is the due time that was sent; `firedAt` is when, for pruning.
  const _firedCache = new Map<string, { fireAt: number; firedAt: number }>();
  let _seeded = false;
  let _lastOkNow: number | null = null; // `now` of the last tick that finished; the next window starts here
  let _failedTicks = 0;

  // A restart empties the cache, so the first tick reloads it from the inbox rows send() already wrote.
  async function _seedDedupCache() {
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (user_id, data_json->>'setId')
         user_id AS "userId", data_json->>'setId' AS "setId", data_json->>'fireAtMs' AS "fireAtMs", created_at AS "firedAt"
       FROM notification_log
       WHERE type = 'set_reminder' AND platform = 'inbox' AND created_at > NOW() - make_interval(secs => $1)
         AND data_json->>'setId' IS NOT NULL
       ORDER BY user_id, data_json->>'setId', created_at DESC`,
      [config.REMINDER_DEDUP_TTL_MS / 1000],
    );
    for (const r of rows) {
      _firedCache.set(`${r.userId}:${r.setId}`, {
        fireAt: Number.parseInt(r.fireAtMs, 10),
        firedAt: new Date(r.firedAt).getTime(),
      });
    }
    _seeded = true;
  }

  function _cleanDedupCache() {
    const cutoff = Date.now() - config.REMINDER_DEDUP_TTL_MS;
    for (const [key, { firedAt }] of _firedCache) {
      if (firedAt < cutoff) _firedCache.delete(key);
    }
  }

  /**
   * Compute absolute timestamp for a set given festival day date and set start time.
   * festival_days stores date as 'YYYY-MM-DD', festival_sets stores start_time as 'HH:MM'.
   *
   * `timeZone` (optional IANA id): when supplied the wall-clock is anchored in
   * the FESTIVAL's zone (DST-correct, absolute epoch-ms) so reminders fire at the
   * right real-world instant for attendees whose device is in another zone. When
   * absent or invalid, the wall-clock is read in the server's local time.
   *
   * A start before 06:00 belongs to the previous logical day, so it lands on the
   * next calendar day after `dayDate`.
   */
  function computeSetStartMs(dayDate: any, startTime: any, timeZone?: string | null) {
    if (!dayDate || !startTime) return null;
    const dateStr = typeof dayDate === 'object' ? dayDate.toISOString().slice(0, 10) : String(dayDate).slice(0, 10);
    const [h, m] = startTime.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    // Pass the parsed numbers: shared throws on the empty part that Number() reads as 0 (':30').
    const set = { startTime: `${h}:${m}`, endTime: '', date: dateStr };
    return getSetTimeBounds(set, [], resolveFestivalTimeZone({ timeZone }))?.startMs ?? null;
  }

  async function processProfileReminders(
    profile: any,
    setLookup: Map<string, any>,
    festival: any,
    now: number,
    { notify, logger, from }: any,
  ) {
    let reminders: any;
    try {
      reminders =
        typeof profile.remindersJson === 'string' ? JSON.parse(profile.remindersJson) : profile.remindersJson || {};
    } catch (err: any) {
      logger.warn('reminder json parse failed, skipping profile', { userId: profile.userId, error: err.message });
      return;
    }

    let mustSetIds: string[] = [];
    if (profile.mustSeeLead != null) {
      try {
        mustSetIds = typeof profile.mustSetIds === 'string' ? JSON.parse(profile.mustSetIds) : profile.mustSetIds || [];
      } catch (err: any) {
        logger.warn('must set ids parse failed, skipping profile', { userId: profile.userId, error: err.message });
        return;
      }
    }

    // The query loads only the must picks, so the picks map holds nothing else.
    const mustPicks = Object.fromEntries(mustSetIds.map((id) => [id, 'must' as const]));
    for (const [setId, minutesBefore] of Object.entries(effectiveReminders(reminders, mustPicks, profile.mustSeeLead))) {
      const setInfo = setLookup.get(setId);
      if (!setInfo) continue;

      const fireAt = setInfo.startMs - minutesBefore * 60_000;
      if (fireAt < from || fireAt > now + config.REMINDER_FIRE_WINDOW_MS) continue;

      // Dedup check: a set that moved is due again. A logged row with no readable fireAtMs is NaN, which counts as sent.
      const dedupKey = `${profile.userId}:${setId}`;
      const fired = _firedCache.get(dedupKey);
      if (fired && !(Math.abs(fireAt - fired.fireAt) > MOVED_SET_TOLERANCE_MS)) continue;

      // Fire FCM
      try {
        const result = await notify({
          userId: profile.userId,
          type: 'set_reminder',
          title: reminderPushTitle(setInfo.artistName, minutesBefore),
          body: setInfo.stageName
            ? `${formatClock12(setInfo.startTime)} at ${setInfo.stageName}`
            : `Starts at ${formatClock12(setInfo.startTime)}`,
          data: {
            type: 'set_reminder',
            festivalId: festival.id,
            setId,
            fireAtMs: fireAt,
            deepLink: appLink(config, `/set/${setId}`),
          },
          threadId: `reminder-${setId}`,
        });
        // Once the inbox row is written, send() queues its own retries: a second call would write the row again.
        if (result?.sent > 0 || result?.localCovered > 0 || result?.inboxed) {
          _firedCache.set(dedupKey, { fireAt, firedAt: now });
        }
        if (result?.sent > 0) {
          logger.debug('reminder fired', { userId: profile.userId, setId, minutesBefore });
        } else if (result?.localCovered > 0) {
          logger.debug('reminder covered by device', { userId: profile.userId, setId, minutesBefore });
        } else if (result?.inboxed && result.reason) {
          logger.debug('reminder in inbox only', { userId: profile.userId, setId, minutesBefore, reason: result.reason });
        } else {
          logger.warn('reminder not delivered', {
            userId: profile.userId,
            setId,
            reason: result?.reason,
          });
        }
      } catch (err: any) {
        logger.warn('reminder send failed', { userId: profile.userId, setId, error: err.message });
      }
    }
  }

  let _ticking = false;

  async function tick() {
    // An overlapping tick would re-send: the dedup mark lands only after notify resolves.
    if (_ticking) {
      log.warn('reminder tick skipped: previous tick still running');
      return;
    }
    _ticking = true;
    try {
      // 1. Find active festivals with a day near today. A lead is at most 60 minutes, so 2 days each way covers
      // the time-zone gap to the database date, sets after midnight and the catch-up window.
      const { rows: festivals } = await pool.query(
        `SELECT id, name, time_zone AS "timeZone" FROM festivals WHERE deleted_at IS NULL AND archived_at IS NULL
           AND EXISTS (SELECT 1 FROM festival_days d WHERE d.festival_id = festivals.id
                       AND d.date BETWEEN (CURRENT_DATE - 2)::text AND (CURRENT_DATE + 2)::text)`,
      );
      if (festivals.length === 0) {
        _failedTicks = 0;
        return;
      }

      // Fail closed: sending without the seed could repeat reminders the last process already sent.
      if (!_seeded) await _seedDedupCache();

      const now = Date.now();
      // After a failed tick or a restart, part of the fire window was never scanned: reach back to the last
      // scanned instant, or the full catch-up when this process has none.
      // Dedup (_firedCache, seeded from the inbox) keeps the overlap from re-sending.
      const from = Math.max(_lastOkNow ?? 0, now - MAX_CATCH_UP_MS);
      _cleanDedupCache();

      for (const festival of festivals) {
        // 2. Query profiles with active reminders for this festival
        const { rows } = await pool.query(
          `
          SELECT
            fp.id,
            fp.user_id AS "userId",
            fp.reminders_json AS "remindersJson",
            fp.picks_json AS "picksJson",
            np.set_reminders AS "setReminders",
            np.must_see_reminder_minutes AS "mustSeeLead",
            CASE WHEN np.must_see_reminder_minutes IS NULL THEN '[]'::jsonb ELSE
              COALESCE((SELECT jsonb_agg(p.set_id) FROM festival_profile_picks p
                        WHERE p.profile_id = fp.id AND p.priority = 'must'), '[]'::jsonb)
            END AS "mustSetIds"
          FROM
            festival_profiles fp
            LEFT JOIN notification_preferences np ON np.user_id = fp.user_id
          WHERE
            fp.festival_id = $1
            AND fp.deleted_at IS NULL
            AND ((fp.reminders_json IS NOT NULL AND fp.reminders_json != '{}'::jsonb)
                 OR np.must_see_reminder_minutes IS NOT NULL)
        `,
          [festival.id],
        );
        // set_reminders is an INTEGER; a user with no preference row reads as null and stays opted in.
        const profiles = rows.filter((p: any) => p.setReminders !== 0);
        if (profiles.length === 0) continue;

        // 3. Load days, stages, and sets from normalized tables
        const [daysResult, stagesResult, setsResult] = await Promise.all([
          pool.query('SELECT day_index, label, date FROM festival_days WHERE festival_id = $1', [festival.id]),
          pool.query('SELECT id, name FROM festival_stages WHERE festival_id = $1', [festival.id]),
          pool.query(
            'SELECT id, day_index, artist, artists, stage_id, start_time AS "startTime", end_time AS "endTime" FROM festival_sets WHERE festival_id = $1',
            [festival.id],
          ),
        ]);

        const dayMap = new Map<any, any>(daysResult.rows.map((d: any) => [d.day_index, d]));
        const stageMap = new Map<any, any>(stagesResult.rows.map((s: any) => [s.id, s]));

        // Build set lookup: setId  { startMs, startTime, artistName, stageName }
        const setLookup = new Map<string, any>();
        for (const set of setsResult.rows) {
          const day = dayMap.get(set.day_index);
          if (!day) continue;
          const startMs = computeSetStartMs(day.date, set.startTime, festival.timeZone);
          if (!startMs) continue;
          let artistName: string;
          if (set.artists && Array.isArray(set.artists) && set.artists.length > 0) {
            artistName = set.artists.map((a: any) => a.name || a).join(' b2b ');
          } else {
            artistName = set.artist || 'Unknown';
          }
          const stage = stageMap.get(set.stage_id);
          setLookup.set(set.id, {
            startMs,
            startTime: set.startTime,
            artistName,
            stageName: stage ? stage.name : '',
          });
        }
        if (setLookup.size === 0) continue;

        const deps = { notify: notificationService.send.bind(notificationService), logger: log, from };
        // Bounded parallel: one slow FCM send must not push later reminders past their window.
        let next = 0;
        const worker = async () => {
          while (next < profiles.length) {
            await processProfileReminders(profiles[next++], setLookup, festival, now, deps);
          }
        };
        await Promise.all(Array.from({ length: Math.min(REMINDER_SEND_CONCURRENCY, profiles.length) }, worker));
      }
      _lastOkNow = now;
      _failedTicks = 0;
    } catch (err: any) {
      _failedTicks++;
      const transient = isTransientConnectError(err) && _failedTicks < CONNECT_FAILURES_BEFORE_ERROR;
      log[transient ? 'warn' : 'error']('reminder scheduler tick failed', {
        error: err.message,
        consecutiveFailures: _failedTicks,
      });
    } finally {
      // eslint-disable-next-line require-atomic-updates -- only this tick set it true; the guard returns before touching it
      _ticking = false;
    }
  }

  let _timer: ReturnType<typeof setInterval> | null = null;

  function start() {
    if (_timer) return;
    _timer = setInterval(tick, config.REMINDER_TICK_INTERVAL_MS);
    _timer.unref();
    log.info('reminder scheduler started', { instance: process.env.NODE_APP_INSTANCE });
  }

  function stop() {
    if (_timer) {
      clearInterval(_timer);
      _timer = null;
    }
    _firedCache.clear();
    _seeded = false;
    _lastOkNow = null;
    _failedTicks = 0;
  }

  return { start, stop, tick, _timer: () => _timer };
}

export { createReminderScheduler, reminderPushTitle };
