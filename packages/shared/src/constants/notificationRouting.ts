import type { NotificationBoolKey } from '../utils/notificationSettings';

/**
 * DC7: push type → Android channel. Every type must name its channel.
 * crew_* types route to the 'crew' channel (DEFAULT importance) so users can
 * silence crew pings without losing their 'set-reminders' (HIGH) channel.
 * schedule_change gets its own HIGH 'schedule' channel; marketing-style nudges
 * (lineup, set times, wrap, rating) share the quieter 'news' channel so they
 * can be silenced without losing schedule changes.
 */
export const NOTIFICATION_TYPE_CHANNEL = {
  crew_sos: 'sos',
  crew_update: 'crew',
  crew_reformed: 'crew',
  crew_meeting_point: 'crew',
  crew_poll: 'crew',
  crew_money: 'crew',
  crew_ride: 'crew',
  crew_nudge: 'crew',
  // Exists on every build since DC7 (useMobilePush.ts); 'updates' was the legacy fallback.
  set_reminder: 'set-reminders',
  schedule_change: 'schedule',
  festival_announcement: 'announcements',
  lineup_drop: 'news',
  days_out: 'news',
  set_times_out: 'news',
  wrap_ready: 'news',
  rate_prompt: 'news',
} as const;

/** Push type → the preference that turns it off. crew_sos is absent on purpose: an emergency has no opt-out. */
export const NOTIFICATION_TYPE_PREF = {
  crew_update: 'crewUpdates',
  schedule_change: 'scheduleChanges',
  set_reminder: 'setReminders',
  // M3 re-engagement triggers — each has its own per-type opt-out column.
  lineup_drop: 'lineupDrops',
  // "New lineups and set times" covers both announcements; no column of its own.
  set_times_out: 'lineupDrops',
  // Days announced by an admin before any set has a time: same switch, no column of its own.
  days_out: 'lineupDrops',
  crew_reformed: 'crewReformed',
  wrap_ready: 'wrapReady',
  // The Wrap toggle covers the morning rate prompt too (no own column).
  rate_prompt: 'wrapReady',
  crew_meeting_point: 'crewMeetingPoints',
  crew_poll: 'crewPolls',
  crew_money: 'crewMoney',
  crew_ride: 'crewRides',
  // T52 "Looking for you".
  crew_nudge: 'crewNudges',
  // Admin announcements share the "Schedule changes" switch: no own preference column.
  festival_announcement: 'scheduleChanges',
} as const satisfies Partial<Record<keyof typeof NOTIFICATION_TYPE_CHANNEL, NotificationBoolKey>>;
