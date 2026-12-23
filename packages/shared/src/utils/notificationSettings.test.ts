import { describe, it, expect } from 'vitest';
import {
  visibleNotificationRows,
  isValidQuietWindow,
  describeScheduleNotice,
  formatReminderLead,
  MUST_SEE_REMINDER_OPTIONS,
  mustSeeOptionLabel,
  NOTIFICATION_TYPE_ROWS,
  QUIET_HOURS_PRESETS,
  QUIET_TIME_OPTIONS,
  quietHoursHint,
  quietPresetLabel,
} from './notificationSettings';
import { NOTIFICATION_TOPIC_COPY } from '../constants/accountSettings';

describe('notificationSettings', () => {
  it('words the quiet-hours hint once, with the SOS and nudge exceptions the server applies', () => {
    expect(quietHoursHint('11 PM–8 AM', 'Denver')).toBe(
      'Mutes alerts 11 PM–8 AM (Denver time), except SOS and nudges from your crew.',
    );
    expect(quietHoursHint('11 PM–8 AM')).toBe('Mutes alerts 11 PM–8 AM, except SOS and nudges from your crew.');
    expect(quietHoursHint(null)).toBe('Mutes alerts during your chosen window, except SOS and nudges from your crew.');
  });

  it('names the global crew and schedule rows from the per-festival topic labels', () => {
    const label = (key: string) => NOTIFICATION_TYPE_ROWS.find((r) => r.key === key)?.label;
    expect(label('crewUpdates')).toBe(NOTIFICATION_TOPIC_COPY.topicLabels.crew);
    expect(label('scheduleChanges')).toBe(NOTIFICATION_TOPIC_COPY.topicLabels.schedule);
  });

  it('hides the three crew rows that have no sender yet', () => {
    const keys = visibleNotificationRows().map((r) => r.key);
    expect(keys).toHaveLength(8);
    for (const k of ['crewPolls', 'crewMoney', 'crewRides']) expect(keys).not.toContain(k);
    expect(keys).toContain('crewMeetingPoints');
  });

  it('gives crew nudges their own switch, separate from crew picks', () => {
    const rows = visibleNotificationRows();
    expect(rows.find((r) => r.key === 'crewUpdates')?.hint).toBe('When someone in your crew changes their picks.');
    const nudge = rows.find((r) => r.key === 'crewNudges');
    expect(nudge?.label).toBe('Nudges from your crew');
    expect(nudge?.hint).toBe('When a crewmate nudges you to check in. These still arrive during quiet hours.');
    expect(rows.findIndex((r) => r.key === 'crewNudges')).toBe(rows.findIndex((r) => r.key === 'crewUpdates') + 1);
  });

  it('validates quiet windows', () => {
    expect(isValidQuietWindow('04:00', '04:00')).toBe(false);
    expect(isValidQuietWindow('04:00', '11:00')).toBe(true);
    expect(isValidQuietWindow('24:00', '11:00')).toBe(false);
    expect(isValidQuietWindow('4:00', '11:00')).toBe(false);
  });

  it('describes the schedule notice', () => {
    expect(describeScheduleNotice({ changes: 1, people: 1, notified: true })).toBe(
      'Saved. 1 person picked or set a reminder on the changed sets and will get an alert, unless they turned schedule alerts off.',
    );
    expect(describeScheduleNotice({ changes: 2, people: 3, notified: true })).toContain('3 people picked');
    expect(describeScheduleNotice({ changes: 1, people: 0, notified: false })).toBe(
      'Saved. No one had picked, set a reminder on or marked what changed, so no alerts were sent.',
    );
    expect(describeScheduleNotice({ changes: 1, people: 2, notified: false })).toBe('Saved without alerts.');
    expect(describeScheduleNotice({ changes: 0, people: 0, notified: false })).toBe('Festival updated');
    // An organizer's alert waits for an admin, so the save says so instead of promising an alert now.
    expect(describeScheduleNotice({ changes: 2, people: 5, notified: false, held: true })).toBe(
      'Changes are saved. Festie will alert attendees after a quick check.',
    );
    expect(describeScheduleNotice({ changes: 2, people: 12, notified: true, marked: 8 })).toBe(
      'Saved. 12 people will get an alert: 8 marked a cancelled act and 4 picked or set a reminder on the changed sets, unless they turned schedule alerts off.',
    );
    // An organizer's answer carries no count below 20 people.
    expect(describeScheduleNotice({ changes: 1, notified: true })).toBe(
      'Saved. People who picked or set a reminder on the changed sets will get an alert, unless they turned schedule alerts off.',
    );
    expect(describeScheduleNotice({ changes: 1, notified: false })).toBe('Saved without alerts.');
    expect(describeScheduleNotice({ changes: 1, people: 2, notified: true, marked: 2 })).toBe(
      'Saved. 2 people will get an alert: 2 marked a cancelled act, unless they turned schedule alerts off.',
    );
  });

  it('labels must-see options', () => {
    expect(MUST_SEE_REMINDER_OPTIONS).toEqual([null, 5, 10, 15, 30, 60]);
    expect(mustSeeOptionLabel(null)).toBe('Off');
    expect(mustSeeOptionLabel(15)).toBe('15 min before');
    expect(mustSeeOptionLabel(60)).toBe('1 hour before');
  });
});

describe('formatReminderLead', () => {
  it('says 1 hour for 60 minutes and N min otherwise', () => {
    expect(formatReminderLead(60)).toBe('1 hour');
    expect(formatReminderLead(15)).toBe('15 min');
  });
});

describe('quiet hours labels', () => {
  it('builds the Festival nights label from its times and leaves other presets plain', () => {
    const labels = QUIET_HOURS_PRESETS.map(quietPresetLabel);
    expect(labels).toEqual(['Nights', 'Festival nights (4 AM to 11 AM)']);
  });

  it('offers every 15 minutes of the day', () => {
    expect(QUIET_TIME_OPTIONS).toHaveLength(96);
    expect(QUIET_TIME_OPTIONS[0]).toEqual({ value: '00:00', label: '12:00 AM' });
    expect(QUIET_TIME_OPTIONS[95]?.value).toBe('23:45');
    expect(QUIET_TIME_OPTIONS.every((o) => isValidQuietWindow(o.value, '12:34'))).toBe(true);
  });
});
