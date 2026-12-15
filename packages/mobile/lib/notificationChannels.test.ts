import { mutedPrefKeys } from './notificationChannels';

const NONE = 0;
const DEFAULT = 3;

describe('mutedPrefKeys', () => {
  it('returns every crew key for a muted crew channel', () => {
    expect([...mutedPrefKeys([{ id: 'crew', importance: NONE }], NONE)].sort()).toEqual(
      ['crewMeetingPoints', 'crewMoney', 'crewNudges', 'crewPolls', 'crewReformed', 'crewRides', 'crewUpdates'],
    );
  });
  it('returns nothing for a set-reminders channel at default importance', () => {
    expect(mutedPrefKeys([{ id: 'set-reminders', importance: DEFAULT }], NONE).size).toBe(0);
  });
  it('maps the news and schedule channels to their prefs', () => {
    expect([...mutedPrefKeys([{ id: 'news', importance: NONE }], NONE)].sort()).toEqual(['lineupDrops', 'wrapReady']);
    expect([...mutedPrefKeys([{ id: 'schedule', importance: NONE }], NONE)]).toEqual(['scheduleChanges']);
  });
  it('maps announcements to scheduleChanges only and leaves the updates fallback empty', () => {
    expect([...mutedPrefKeys([{ id: 'announcements', importance: NONE }], NONE)]).toEqual(['scheduleChanges']);
    expect(mutedPrefKeys([{ id: 'updates', importance: NONE }], NONE).size).toBe(0);
  });
});
