import { describe, it, expect } from 'vitest';
import { REMINDER_LEAD_MINUTES, reminderDeliveryProblem, type ReminderPermission } from './reminderDelivery';

const ok = { hasReminder: true, permission: 'granted' as ReminderPermission, setRemindersPref: true };

// Pinned: the CHECK in migrations/069_notification_prefs_types.sql allows only these values.
it('offers only the lead times the database accepts', () => {
  expect(REMINDER_LEAD_MINUTES).toEqual([5, 10, 15, 30, 60]);
});

describe('reminderDeliveryProblem', () => {
  it('returns null when no reminder is set, whatever the state', () => {
    expect(reminderDeliveryProblem({ hasReminder: false, permission: 'denied', setRemindersPref: false })).toBeNull();
  });

  it('returns null when granted and the preference is on', () => {
    expect(reminderDeliveryProblem(ok)).toBeNull();
  });

  it('checks the preference before the permission', () => {
    expect(reminderDeliveryProblem({ ...ok, setRemindersPref: false })).toBe('pref-off');
    expect(reminderDeliveryProblem({ ...ok, setRemindersPref: false, permission: 'denied' })).toBe('pref-off');
  });

  it('flags granted permission with no push subscription only when the caller reports it', () => {
    expect(reminderDeliveryProblem({ ...ok, pushSubscribed: false })).toBe('not-subscribed');
    expect(reminderDeliveryProblem({ ...ok, pushSubscribed: true })).toBeNull();
    expect(reminderDeliveryProblem(ok)).toBeNull();
    expect(reminderDeliveryProblem({ ...ok, pushSubscribed: false, permission: 'denied' })).toBe('denied');
  });

  it('maps each non-granted permission to its problem', () => {
    expect(reminderDeliveryProblem({ ...ok, permission: 'default' })).toBe('not-enabled');
    expect(reminderDeliveryProblem({ ...ok, permission: 'denied' })).toBe('denied');
    expect(reminderDeliveryProblem({ ...ok, permission: 'unsupported' })).toBe('unsupported');
    expect(reminderDeliveryProblem({ ...ok, permission: 'ios-needs-install' })).toBe('ios-needs-install');
  });
});
