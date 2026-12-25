import { describe, it, expect } from 'vitest';
import { buildOngoingNotificationModel, pickOngoingMeetingPoint, type OngoingSetInput } from './ongoingNotification';
import { formatTimeCompact } from './format';
import type { CrewMeetingPoint, FestivalDay } from '../types/domain';

const DAY = '2026-09-04';
const days: FestivalDay[] = [
  {
    id: 'd0',
    festivalId: 'f1',
    date: DAY,
    dayIndex: 0,
    createdAt: '',
    updatedAt: '',
  },
];

function set(id: string, startTime: string, endTime: string, name: string): OngoingSetInput {
  return {
    set: { id, startTime, endTime, date: DAY, dayIndex: 0 },
    name,
    stageName: 'Main',
  };
}

// 2026-09-04 in the LOCAL frame (the model uses createDateInLocalFrame).
function localMs(hh: number, mm: number): number {
  const d = new Date();
  d.setFullYear(2026, 8, 4);
  d.setHours(hh, mm, 0, 0);
  return d.getTime();
}

function mp(over: Partial<CrewMeetingPoint> = {}): CrewMeetingPoint {
  return {
    id: 'mp1',
    crew_id: 'c1',
    created_by: 'u1',
    label: 'Tower',
    location: 'NE corner',
    type: 'during',
    meet_at: null,
    stage_reference: null,
    active: true,
    created_at: '2026-09-04T10:00:00Z',
    ...over,
  };
}

describe('buildOngoingNotificationModel', () => {
  it('is inactive when there are no timed picks', () => {
    const m = buildOngoingNotificationModel({ sets: [], days, now: localMs(20, 0) });
    expect(m.active).toBe(false);
    expect(m.title).toBeNull();
  });

  it('is inactive well before the festival window (beyond lead-in)', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    // 6h before first set — outside the 1h lead-in.
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(14, 0) });
    expect(m.active).toBe(false);
  });

  it('activates within the lead-in and shows the NEXT set with a countdown', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(19, 35) });
    expect(m.active).toBe(true);
    expect(m.focusSet).toEqual({ id: 's1', name: 'Anyma', kind: 'next' });
    expect(m.title).toContain('Next: Anyma');
    expect(m.title).toContain('25m');
    // The native timer and title carry the countdown; the body does not repeat it.
    expect(m.body).toBe('Anyma · Main · 8:00 PM');
  });

  it('shows the absolute start time instead of a countdown when asked', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(19, 35), absoluteTime: true });
    expect(m.title).toBe('Next: Anyma at 8:00 PM');
  });

  it('says "starting now" instead of "in now" inside the last minute', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(19, 59) + 40_000 });
    expect(m.title).toBe('Next: Anyma, starting now');
    expect(m.body).not.toContain('in now');
  });

  it('counts whole minutes as "in N min" on Now & Next does', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(19, 40) + 1000 });
    expect(m.title).toBe('Next: Anyma in 19m');
  });

  it('shows the NOW set while it is playing, with until-clock', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(20, 30) });
    expect(m.focusSet?.kind).toBe('now');
    expect(m.title).toBe('Now: Anyma');
    expect(m.body).toContain('until 9:00 PM');
  });

  it('appends an offline-honest meeting-point line with an updated time', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({
      sets,
      days,
      meetingPoints: [mp()],
      now: localMs(20, 30),
    });
    expect(m.meetingPointLabel).toBe('Tower');
    expect(m.body).toContain('Meet: Tower');
    expect(m.body).toMatch(/Meet: Tower \(NE corner\) · updated \d{1,2}:\d{2}/);
    expect(m.body).not.toContain('last-synced');
    // NEVER implies live/real-time.
    expect(m.body?.toLowerCase()).not.toContain('live');
  });

  it('is inactive long after the last set ends (beyond linger)', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(23, 0) });
    expect(m.active).toBe(false);
  });

  it('stays active between sets and surfaces just the meeting point', () => {
    const sets = [set('s1', '20:00', '20:30', 'A'), set('s2', '22:00', '23:00', 'B')];
    // 21:00 is between the two sets but inside the window.
    const m = buildOngoingNotificationModel({
      sets,
      days,
      meetingPoints: [mp()],
      now: localMs(21, 0),
    });
    expect(m.active).toBe(true);
    // s2 is the next set, so it focuses s2 rather than going meeting-point-only.
    expect(m.focusSet?.id).toBe('s2');
  });
});

describe('buildOngoingNotificationModel between sets', () => {
  it('says that nothing else is picked when nothing is left to show', () => {
    const sets = [set('s1', '20:00', '20:30', 'A')];
    const m = buildOngoingNotificationModel({ sets, days, now: localMs(20, 45) });
    expect(m.active).toBe(true);
    expect(m.title).toBe('Nothing else picked');
    expect(m.body).toBe('Pick a set in the lineup');
  });
});

describe('buildOngoingNotificationModel card fields', () => {
  const sets = [{ ...set('s1', '20:00', '21:00', 'Anyma'), stageColor: '#496ea2' }];
  const card = (over: Partial<Parameters<typeof buildOngoingNotificationModel>[0]>) => {
    const { kind, name, stage, stageColor, time, note } = buildOngoingNotificationModel({ sets, days, now: localMs(20, 30), ...over });
    return { kind, name, stage, stageColor, time, note };
  };

  it('gives each fact one field, before the set and while it plays', () => {
    const facts = { name: 'Anyma', stage: 'Main', stageColor: '#496ea2', note: '' };
    expect(card({ now: localMs(19, 35) })).toEqual({ ...facts, kind: 'next', time: '8 PM' });
    expect(card({})).toEqual({ ...facts, kind: 'now', time: 'until 9 PM' });
  });

  it('never repeats the set name in its second line', () => {
    for (const now of [localMs(19, 35), localMs(20, 30), localMs(21, 10)]) {
      const { name, stage, time, note } = card({ now, meetingPoints: [mp()] });
      expect(`${stage}, ${time}, ${note}`).not.toContain(name);
    }
  });

  it('carries the meeting point as the last line, and as the hint when nothing is left', () => {
    expect(card({ meetingPoints: [mp()] }).note).toMatch(/^Meet: Tower \(NE corner\) · updated /);
    const left = card({ now: localMs(21, 10) });
    expect(left).toEqual({ kind: 'none', name: 'Nothing else picked', stage: '', stageColor: '', time: '', note: 'Pick a set in the lineup' });
    expect(card({ now: localMs(21, 10), meetingPoints: [mp()] }).note).toMatch(/^Pick a set in the lineup\nMeet: Tower/);
  });

  it('counts a set without an end as one hour, also past midnight', () => {
    const late = [{ ...sets[0]!, stageName: null, set: { ...sets[0]!.set, startTime: '23:30', endTime: '' } }];
    expect(card({ sets: late, now: localMs(23, 45) })).toMatchObject({ kind: 'now', stage: '', time: 'until 12:30 AM' });
    // The end label goes to the formatter as 24:30, so a 24-hour clock must turn it over too.
    expect(formatTimeCompact('24:30', 'en-GB')).toBe('00:30');
  });
});

describe('buildOngoingNotificationModel with a festival zone', () => {
  it('reads set bounds and the clock in the festival zone', () => {
    const sets = [set('s1', '20:00', '21:00', 'Anyma')];
    // 20:30 EDT (UTC-4) on 2026-09-04 is 00:30Z on 2026-09-05.
    const now = Date.UTC(2026, 8, 5, 0, 30);
    const m = buildOngoingNotificationModel({ sets, days, now, timeZone: 'America/New_York' });
    expect(m.title).toBe('Now: Anyma');
    expect(m.body).toContain('until 9:00 PM');
  });
});

describe('pickOngoingMeetingPoint', () => {
  it('returns null for an empty list', () => {
    expect(pickOngoingMeetingPoint([])).toBeNull();
  });

  it('prefers an active point over an inactive newer one', () => {
    const inactiveNewer = mp({ id: 'a', active: false, created_at: '2026-09-04T12:00:00Z' });
    const activeOlder = mp({ id: 'b', active: true, created_at: '2026-09-04T09:00:00Z' });
    expect(pickOngoingMeetingPoint([inactiveNewer, activeOlder])?.id).toBe('b');
  });

  it('falls back to the most recent when none are flagged active', () => {
    const older = mp({ id: 'a', active: false, created_at: '2026-09-04T09:00:00Z' });
    const newer = mp({ id: 'b', active: false, created_at: '2026-09-04T12:00:00Z' });
    expect(pickOngoingMeetingPoint([older, newer])?.id).toBe('b');
  });
});
