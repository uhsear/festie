import { NOTIFICATION_TOPIC_COPY } from '../constants/accountSettings';
import { formatTime, formatTimeCompact } from './format';
import { REMINDER_LEAD_MINUTES, type ReminderLead } from './reminderDelivery';

export type NotificationBoolKey =
  | 'setReminders'
  | 'scheduleChanges'
  | 'crewUpdates'
  | 'crewMeetingPoints'
  | 'crewPolls'
  | 'crewMoney'
  | 'crewRides'
  | 'crewNudges'
  | 'lineupDrops'
  | 'crewReformed'
  | 'wrapReady';

export interface NotificationTypeRow {
  key: NotificationBoolKey;
  label: string;
  hint: string;
  /** True when the reminder is scheduled on the device, so it does not depend on push. */
  onDevice: boolean;
  /** False until a sender exists for the type. */
  live: boolean;
}

// Tranches 24, 26 and 30 set `live: true` on their row when they add a sender.
export const NOTIFICATION_TYPE_ROWS: readonly NotificationTypeRow[] = [
  { key: 'setReminders', label: 'Set reminders', hint: 'Before a set you asked to be reminded about.', onDevice: true, live: true },
  { key: 'scheduleChanges', label: NOTIFICATION_TOPIC_COPY.topicLabels.schedule, hint: 'When a set you picked moves or is removed, and announcements from Festie about your festival.', onDevice: false, live: true },
  { key: 'crewUpdates', label: NOTIFICATION_TOPIC_COPY.topicLabels.crew, hint: 'When someone in your crew changes their picks.', onDevice: false, live: true },
  { key: 'crewNudges', label: 'Nudges from your crew', hint: 'When a crewmate nudges you to check in. These still arrive during quiet hours.', onDevice: false, live: true },
  { key: 'crewMeetingPoints', label: 'Meeting points', hint: "When your crew sets a meeting point, or moves or cancels one you're coming to.", onDevice: false, live: true },
  { key: 'crewPolls', label: 'Polls', hint: 'When your crew starts or closes a poll.', onDevice: false, live: false },
  { key: 'crewMoney', label: 'Money', hint: 'Expenses and settle-up in your crew.', onDevice: false, live: false },
  { key: 'crewRides', label: 'Rides', hint: 'Ride offers and changes in your crew.', onDevice: false, live: false },
  { key: 'lineupDrops', label: 'New lineups, days and set times', hint: 'A festival you follow or went to before posts its lineup, days or set times. By push and email.', onDevice: false, live: true },
  { key: 'crewReformed', label: 'Crew re-forms', hint: 'A past crew reunites for a new festival. By push and email.', onDevice: false, live: true },
  { key: 'wrapReady', label: 'Wrap and rating nudges', hint: "A morning nudge to rate yesterday's sets, and your Festival Wrap when it is ready.", onDevice: false, live: true },
];

export function visibleNotificationRows(): NotificationTypeRow[] {
  return NOTIFICATION_TYPE_ROWS.filter((r) => r.live);
}

/** Matches DND_EXEMPT_TYPES in lib/notifications/send.ts: SOS and crew nudges still come through. */
const QUIET_EXCEPTIONS = 'except SOS and nudges from your crew';

/** The quiet-hours hint both platforms show. `window` is the formatted time range, `zone` an optional city. */
export function quietHoursHint(window?: string | null, zone?: string | null): string {
  if (!window) return `Mutes alerts during your chosen window, ${QUIET_EXCEPTIONS}.`;
  return `Mutes alerts ${window}${zone ? ` (${zone} time)` : ''}, ${QUIET_EXCEPTIONS}.`;
}

/** Label for the action that leads from the inbox to the notification settings. */
export const NOTIFICATION_SETTINGS_LABEL = 'Notification settings';

/** The window quiet hours start with until the user picks one. */
export const DEFAULT_QUIET_WINDOW = { start: '23:00', end: '08:00' } as const;

export const QUIET_HOURS_PRESETS: readonly { id: string; label: string; start: string; end: string }[] = [
  { id: 'nights', label: 'Nights', ...DEFAULT_QUIET_WINDOW },
  { id: 'festival', label: 'Festival nights', start: '04:00', end: '11:00' },
];

/** The chip text for a preset. Festival nights spell out the window because its name does not. */
export function quietPresetLabel(p: { id: string; label: string; start: string; end: string }): string {
  return p.id === 'festival' ? `${p.label} (${formatTimeCompact(p.start)} to ${formatTimeCompact(p.end)})` : p.label;
}

/** Every 15 minutes of the day as HH:MM values with 12-hour labels, for a quiet-hours time picker. */
export const QUIET_TIME_OPTIONS: readonly { value: string; label: string }[] = Array.from({ length: 96 }, (_, i) => {
  const value = `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`;
  return { value, label: formatTime(value) };
});

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidQuietWindow(start: string, end: string): boolean {
  return HHMM_RE.test(start) && HHMM_RE.test(end) && start !== end;
}

export const MUST_SEE_REMINDER_OPTIONS: readonly (ReminderLead | null)[] = [null, ...REMINDER_LEAD_MINUTES];

/** A reminder lead time as people say it: 60 is "1 hour", the rest "N min". */
export function formatReminderLead(minutes: number): string {
  return minutes === 60 ? '1 hour' : `${minutes} min`;
}

export function mustSeeOptionLabel(v: number | null): string {
  if (v === null) return 'Off';
  return `${formatReminderLead(v)} before`;
}

/** Which global preference a per-festival topic mute overrides. */
export const TOPIC_GLOBAL_KEY = { crew: 'crewUpdates', schedule: 'scheduleChanges' } as const;

export interface ScheduleNotice {
  changes: number;
  /** Absent in an organizer's answer while fewer than 20 people would be told: no count may point at a few people. */
  people?: number;
  notified: boolean;
  /** People told about a cancelled act because their mark on it was still open. Absent when none. */
  marked?: number;
  /** An organizer's save: the alert waits for an admin instead of going out (plan-v3 6.2). */
  held?: boolean;
}

export function describeScheduleNotice(notice: ScheduleNotice): string {
  if (notice.held) return 'Changes are saved. Festie will alert attendees after a quick check.';
  if (notice.notified) {
    const { people } = notice;
    if (people === undefined) return 'Saved. People who picked or set a reminder on the changed sets will get an alert, unless they turned schedule alerts off.';
    const noun = people === 1 ? 'person' : 'people';
    if (notice.marked) {
      const picked = people - notice.marked;
      const alsoPicked = picked > 0 ? ` and ${picked} picked or set a reminder on the changed sets` : '';
      return `Saved. ${people} ${noun} will get an alert: ${notice.marked} marked a cancelled act${alsoPicked}, unless they turned schedule alerts off.`;
    }
    return `Saved. ${people} ${noun} picked or set a reminder on the changed sets and will get an alert, unless they turned schedule alerts off.`;
  }
  if (notice.changes > 0 && notice.people === 0) return 'Saved. No one had picked, set a reminder on or marked what changed, so no alerts were sent.';
  if (notice.changes > 0) return 'Saved without alerts.';
  return 'Festival updated';
}
