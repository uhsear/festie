import { describe, it, expect } from 'vitest';
import { ACCOUNT_SECTIONS, NOTIFICATION_TOPIC_COPY, THEME_MODE_OPTIONS } from './accountSettings';

describe('ACCOUNT_SECTIONS', () => {
  it('has unique ids', () => {
    const ids = ACCOUNT_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('starts with the five agreed labels', () => {
    expect(ACCOUNT_SECTIONS.slice(0, 5).map((s) => s.label)).toEqual([
      'Account',
      'Notification settings',
      'Privacy and sharing',
      'Offline and data',
      'Appearance',
    ]);
  });
  it('marks only admin as adminOnly', () => {
    const adminOnly = ACCOUNT_SECTIONS.filter((s) => 'adminOnly' in s).map((s) => s.id);
    expect(adminOnly).toEqual(['admin']);
  });
});

describe('THEME_MODE_OPTIONS', () => {
  it('offers stage, daylight and system', () => {
    expect(THEME_MODE_OPTIONS.map((o) => o.value)).toEqual(['stage', 'daylight', 'system']);
  });
});

describe('NOTIFICATION_TOPIC_COPY', () => {
  it('holds the labels web and mobile both render', () => {
    expect(NOTIFICATION_TOPIC_COPY.mustSeeTitle).toBe('All my Must See sets');
    expect(NOTIFICATION_TOPIC_COPY.topicLabels).toEqual({ crew: 'Crew updates', schedule: 'Schedule changes' });
  });
});
