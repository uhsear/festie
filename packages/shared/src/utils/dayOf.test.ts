import { describe, it, expect, afterEach, vi } from 'vitest';
import type { CrewMeetingPoint, FestivalDay, FestivalSet, SosEntry } from '../types/domain';
import {
  whereaboutLine,
  fmtMeetingWhen,
  fmtStartsIn,
  startsInIsRelative,
  festivalStartCopy,
  fmtTimeLeft,
  fmtZonedClock,
  fmtZonedWeekday,
  isAnotherDayThanToday,
  logicalDayEndAt,
  logicalDayIndexAt,
  nowPositionPercent,
  selectActiveMeet,
  selectActiveSos,
  selectCrewWhereabouts,
  selectNowNext,
  showsFestivalWeather,
  sosHeadline,
  sosPillText,
  sosWhen,
} from './dayOf';
import { MISSED_CHECKIN_MESSAGE } from '../constants/config';
import { lostContactLabel } from './liveLocation';

// All zoned: assertions hold in every host zone. New York is UTC-4 in September.
const TZ = 'America/New_York';
const ny = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  // 2026-09 is EDT (UTC-4).
  const [y, mo, d] = date.split('-').map(Number);
  return Date.UTC(y!, mo! - 1, d!, h! + 4, m!);
};

const DAYS = [
  { id: 'd0', festivalId: 'f', date: '2026-09-04', createdAt: '' },
  { id: 'd1', festivalId: 'f', date: '2026-09-05', createdAt: '' },
] as FestivalDay[];

function set(id: string, dayIndex: number, startTime: string, endTime: string): FestivalSet {
  return { id, festivalId: 'f', stageId: 's', dayIndex, startTime, endTime, artist: id, createdAt: '', updatedAt: '' };
}

const SETS = [
  set('early', 0, '18:00', '19:00'),
  set('late', 0, '23:30', '01:30'), // runs past midnight
  set('sat', 1, '20:00', '21:00'),
];

describe('logicalDayEndAt', () => {
  it('returns 06:00 the next day, including after midnight on the same logical day', () => {
    const end = ny('2026-09-05', '06:00');
    expect(logicalDayEndAt(DAYS, ny('2026-09-04', '23:00'), TZ)).toBe(end);
    expect(logicalDayEndAt(DAYS, ny('2026-09-05', '01:00'), TZ)).toBe(end);
  });

  it('is null before day 1', () => {
    expect(logicalDayEndAt(DAYS, ny('2026-09-04', '05:00'), TZ)).toBeNull();
  });
});

describe('logicalDayIndexAt', () => {
  it('keeps 01:00 after midnight on the previous festival day', () => {
    expect(logicalDayIndexAt(DAYS, ny('2026-09-05', '01:00'), TZ)).toBe(0);
    expect(logicalDayIndexAt(DAYS, ny('2026-09-05', '07:00'), TZ)).toBe(1);
    expect(logicalDayIndexAt(DAYS, ny('2026-09-04', '05:00'), TZ)).toBeNull();
  });
});

describe('isAnotherDayThanToday', () => {
  it('is true only while the festival runs and another day is selected', () => {
    const afterMidnight = ny('2026-09-05', '01:00'); // still Friday's night
    expect(isAnotherDayThanToday(0, DAYS, afterMidnight, TZ)).toBe(false);
    expect(isAnotherDayThanToday(1, DAYS, afterMidnight, TZ)).toBe(true);
    expect(isAnotherDayThanToday(undefined, DAYS, afterMidnight, TZ)).toBe(false);
    expect(isAnotherDayThanToday(1, DAYS, ny('2026-09-04', '05:00'), TZ)).toBe(false);
  });
});

describe('selectNowNext', () => {
  const picks = { late: 'must', sat: 'maybe' } as const;

  it('reads a past-midnight pick as live at 00:30 in the festival zone', () => {
    const r = selectNowNext({ sets: SETS, days: DAYS, picks, nowMs: ny('2026-09-05', '00:30'), timeZone: TZ });
    expect(r.phase).toBe('during');
    expect(r.dayIndex).toBe(0);
    expect(r.current.map((s) => s.set.id)).toEqual(['late']);
    expect(r.current[0]!.priority).toBe('must');
    expect(r.upcoming.map((s) => s.set.id)).toEqual(['sat']);
    expect(r.todayCount).toBe(1);
  });

  it('uses the whole lineup for a guest (no picks)', () => {
    const r = selectNowNext({ sets: SETS, days: DAYS, nowMs: ny('2026-09-04', '18:30'), timeZone: TZ });
    expect(r.current.map((s) => s.set.id)).toEqual(['early']);
    expect(r.current[0]!.priority).toBeNull();
    expect(r.upcoming.map((s) => s.set.id)).toEqual(['late', 'sat']);
    expect(r.todayCount).toBe(2);
  });

  it('reports before, with the first set start', () => {
    const r = selectNowNext({ sets: SETS, days: DAYS, picks, nowMs: ny('2026-09-01', '12:00'), timeZone: TZ });
    expect(r.phase).toBe('before');
    expect(r.startsAt).toBe(ny('2026-09-04', '18:00'));
    expect(r.startsAtTimed).toBe(true);
  });

  it('flags startsAt as untimed when no set time is known', () => {
    const r = selectNowNext({ sets: [], days: DAYS, nowMs: ny('2026-09-01', '12:00'), timeZone: TZ });
    expect(r.phase).toBe('before');
    expect(r.startsAtTimed).toBe(false);
    expect(fmtZonedWeekday(r.startsAt!, TZ)).toBe('Fri');
  });

  it('flags an empty lineup during the festival so surfaces do not claim "no picks today"', () => {
    const r = selectNowNext({ sets: [], days: DAYS, picks, nowMs: ny('2026-09-04', '19:30'), timeZone: TZ });
    expect(r.phase).toBe('during');
    expect(r.lineupEmpty).toBe(true);
    expect(selectNowNext({ sets: SETS, days: DAYS, picks, nowMs: ny('2026-09-04', '19:30'), timeZone: TZ }).lineupEmpty).toBe(false);
  });

  it('reports no picks today while other days still have picks', () => {
    const r = selectNowNext({ sets: SETS, days: DAYS, picks: { sat: 'must' }, nowMs: ny('2026-09-04', '19:30'), timeZone: TZ });
    expect(r.phase).toBe('during');
    expect(r.todayCount).toBe(0);
    expect(r.upcoming.map((s) => s.set.id)).toEqual(['sat']);
  });

  it('reports after once the last day is over, and none without days', () => {
    expect(selectNowNext({ sets: SETS, days: DAYS, picks, nowMs: ny('2026-09-07', '12:00'), timeZone: TZ }).phase).toBe(
      'after',
    );
    expect(selectNowNext({ sets: SETS, days: [], picks, nowMs: 0 }).phase).toBe('none');
  });
});

describe('showsFestivalWeather', () => {
  const at = (date: string) => selectNowNext({ sets: SETS, days: DAYS, nowMs: ny(date, '12:00'), timeZone: TZ });
  it('hides current weather after the festival and months before it', () => {
    expect(showsFestivalWeather(at('2026-09-07'), ny('2026-09-07', '12:00'))).toBe(false);
    expect(showsFestivalWeather(at('2026-04-05'), ny('2026-04-05', '12:00'))).toBe(false);
  });
  it('shows it during the festival and in the last days before it', () => {
    expect(showsFestivalWeather(at('2026-09-04'), ny('2026-09-04', '12:00'))).toBe(true);
    expect(showsFestivalWeather(at('2026-09-02'), ny('2026-09-02', '12:00'))).toBe(true);
  });
});

describe('time labels', () => {
  const now = ny('2026-09-04', '18:00');
  it('formats starts-in and time left', () => {
    expect(fmtStartsIn(now + 30_000, now, TZ)).toBe('starting now');
    expect(fmtStartsIn(now + 25 * 60_000, now, TZ)).toBe('in 25 min');
    expect(fmtStartsIn(now + 190 * 60_000, now, TZ)).toBe('in 3 h 10 min');
    expect(fmtStartsIn(ny('2026-09-05', '20:00'), now, TZ)).toBe('Sat 8:00 PM');
    expect(startsInIsRelative(now + 30_000, now)).toBe(true);
    expect(startsInIsRelative(now + 719 * 60_000, now)).toBe(true);
    expect(startsInIsRelative(now + 720 * 60_000, now)).toBe(false);
    expect(fmtTimeLeft(now + 65 * 60_000, now)).toBe('1 h 5 min left');
    expect(fmtZonedClock(ny('2026-09-05', '00:30'), TZ)).toBe('12:30 AM');
  });
});

describe('SOS', () => {
  afterEach(() => vi.useRealTimers());
  const sos = (userId: string, username: string, raisedAt: string, crewId = 'c1'): SosEntry => ({
    crewId,
    userId,
    username,
    raisedAt,
  });

  it('selects the open crew, newest first', () => {
    const list = [
      sos('a', 'Ana', '2026-09-04T20:00:00Z'),
      sos('b', 'Ben', '2026-09-04T21:00:00Z'),
      sos('x', 'Xi', '2026-09-04T22:00:00Z', 'other'),
    ];
    expect(selectActiveSos(list, 'c1').map((e) => e.userId)).toEqual(['b', 'a']);
    expect(selectActiveSos([], 'c1')).toEqual([]);
  });

  it('names who and when', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-04T21:04:00Z'));
    const ben = sos('b', 'Ben', '2026-09-04T21:00:00Z');
    expect(sosHeadline([ben], 'me')).toBe('Ben needs help');
    expect(sosHeadline([ben], 'b')).toBe('You sent an SOS');
    const missed = { ...ben, message: MISSED_CHECKIN_MESSAGE };
    expect(sosHeadline([missed], 'b')).toBe('You missed your check-in');
    expect(sosHeadline([missed], 'me')).toBe('Ben needs help');
    const rows = selectCrewWhereabouts({ members: [{ userId: 'b', name: 'Ben' }], statuses: [], peers: {}, sos: [missed], meetingPoints: [], nowMs: Date.now() } as never);
    expect(rows.map(whereaboutLine)).toEqual(['Ben · Missed their check-in']);
    expect(sosHeadline([ben, sos('a', 'Ana', '2026-09-04T20:00:00Z')], 'me')).toBe('Ben and 1 other need help');
    expect(sosWhen([ben])).toBe('SOS 4m ago');
  });

  it('names the raiser and the minutes in the pill', () => {
    const ben = sos('b', 'Ben', new Date(Date.now() - 4.5 * 60_000).toISOString());
    const ana = sos('a', 'Ana', '2026-09-04T20:00:00Z');
    expect(sosPillText([], 'me')).toBe('');
    expect(sosPillText([ben], 'me')).toBe('Ben, 4 min');
    expect(sosPillText([ben], 'b')).toBe('Your SOS, 4 min');
    expect(sosPillText([ben, ana], 'me')).toBe('Ben and 1 other, 4 min');
    expect(sosPillText([{ ...ben, raisedAt: new Date().toISOString() }], 'me')).toBe('Ben, now');
    expect(sosPillText([{ ...ben, raisedAt: '' }], 'me')).toBe('Ben');
    expect(sosPillText([{ ...ben, raisedAt: '' }, ana], 'me')).toBe('Ben and 1 other');
  });
});

describe('selectCrewWhereabouts', () => {
  it('orders SOS, then live, then status; excludes self', () => {
    const nowMs = Date.parse('2026-09-04T21:00:00Z');
    const rows = selectCrewWhereabouts({
      members: [{ userId: 'me' }, { userId: 'a', name: 'Ana' }, { userId: 'b', name: 'Ben' }, { userId: 'c', username: 'cat' }, { userId: 'd', name: 'Dee' }],
      statuses: [
        {
          crew_id: 'c1',
          user_id: 'a',
          status: 'here',
          target_meeting_point_id: 'mp1',
          eta_minutes: null,
          note: null,
          updated_at: '2026-09-04T20:50:00Z',
        },
      ],
      peers: {
        b: { crewId: 'c1', userId: 'b', username: 'Ben', lat: 0, lng: 0, capturedAt: '', serverAt: '2026-09-04T20:59:50Z' },
      },
      sos: [{ crewId: 'c1', userId: 'c', username: 'cat', raisedAt: '2026-09-04T20:58:00Z' }],
      meetingPoints: [{ id: 'mp1', label: 'Big tree' }],
      selfUserId: 'me',
      nowMs,
    });
    expect(rows.map((r) => r.userId)).toEqual(['c', 'b', 'a', 'd']);
    expect(rows[0]!.name).toBe('cat');
    expect(rows[1]!.live).toBe('live');
    expect(rows[2]!.statusLabel).toBe("I'm here · Big tree");
    expect(rows[3]!.statusLabel).toBeNull();
  });
});

describe('selectCrewWhereabouts battery', () => {
  it('gives battery for a live peer and null for a stale one', () => {
    const nowMs = Date.parse('2026-09-04T21:00:00Z');
    const peer = (userId: string, serverAt: string) => ({
      crewId: 'c1',
      userId,
      username: userId,
      lat: 0,
      lng: 0,
      battery: 55,
      capturedAt: '',
      serverAt,
    });
    const rows = selectCrewWhereabouts({
      members: [{ userId: 'a', name: 'Ana' }, { userId: 'b', name: 'Ben' }],
      statuses: [],
      peers: { a: peer('a', '2026-09-04T20:59:50Z'), b: peer('b', '2026-09-04T20:58:00Z') },
      sos: [],
      meetingPoints: [],
      selfUserId: 'me',
      nowMs,
    });
    expect(rows.find((r) => r.userId === 'a')!.battery).toBe(55);
    expect(rows.find((r) => r.userId === 'b')!.battery).toBeNull();
  });
});

describe('selectCrewWhereabouts lost contact', () => {
  it('gives lostAt for a swept peer and null once they share again', () => {
    const nowMs = Date.parse('2026-09-04T21:00:00Z');
    const base = {
      members: [{ userId: 'a', name: 'Ana' }],
      statuses: [],
      sos: [],
      meetingPoints: [],
      selfUserId: 'me',
      nowMs,
    };
    const lost = selectCrewWhereabouts({ ...base, peers: {}, lostContact: { a: '2026-09-04T20:48:00Z' } });
    expect(lost[0]!.lostAt).toBe(Date.parse('2026-09-04T20:48:00Z'));
    expect(lostContactLabel(lost[0]!.lostAt!, nowMs)).toBe('Lost contact 12 min ago');

    const peer = { crewId: 'c1', userId: 'a', username: 'a', lat: 0, lng: 0, capturedAt: '', serverAt: '2026-09-04T20:59:50Z' };
    const back = selectCrewWhereabouts({ ...base, peers: { a: peer }, lostContact: { a: '2026-09-04T20:48:00Z' } });
    expect(back[0]!.lostAt).toBeNull();
    expect(lostContactLabel(nowMs - 125 * 60_000, nowMs)).toBe('Lost contact 2 h ago');
  });
});

describe('selectActiveMeet', () => {
  const mp = (id: string, meet_at: string | null, extra: Partial<CrewMeetingPoint> = {}): CrewMeetingPoint => ({
    id,
    crew_id: 'c1',
    created_by: 'u',
    label: id,
    location: `${id} spot`,
    type: 'meet',
    meet_at,
    stage_reference: null,
    active: true,
    created_at: '2026-09-01T00:00:00Z',
    ...extra,
  });
  const nowMs = Date.parse('2026-09-04T22:00:00Z');

  it('picks the soonest upcoming point, keeping one that passed under 30 min ago', () => {
    const r = selectActiveMeet({
      meetingPoints: [mp('later', '2026-09-04T23:00:00Z'), mp('just-passed', '2026-09-04T21:45:00Z'), mp('old', '2026-09-04T20:00:00Z')],
      crew: null,
      days: DAYS,
      nowMs,
    });
    expect(r?.id).toBe('just-passed');
  });

  it('falls back to an untimed point, then Home Base', () => {
    expect(selectActiveMeet({ meetingPoints: [mp('pin', null)], crew: null, days: DAYS, nowMs })?.id).toBe('pin');
    const hb = selectActiveMeet({
      meetingPoints: [mp('off', null, { active: false })],
      crew: { homeBaseLocation: 'Camp B12', homeBaseTime: '23:30' },
      days: DAYS,
      nowMs,
    });
    expect(hb).toMatchObject({ kind: 'home-base', location: 'Camp B12', timeText: '23:30' });
    expect(selectActiveMeet({ meetingPoints: [], crew: null, days: DAYS, nowMs })).toBeNull();
  });
});

describe('nowPositionPercent', () => {
  // 2026-07-10 is EDT (UTC-4): 18:00 local = 22:00Z.
  const bounds = { minMin: 14 * 60, maxMin: 26 * 60 }; // 14:00 -> 02:00 next day

  it('returns null for a past festival even when the wall-clock time is in range', () => {
    const now = Date.UTC(2026, 9, 28, 22, 0); // Oct 28, 18:00 EDT
    expect(nowPositionPercent(now, '2026-07-10', bounds, TZ)).toBeNull();
  });

  it('positions the line on the current festival day in the festival zone', () => {
    const now = Date.UTC(2026, 6, 10, 22, 0); // Jul 10, 18:00 EDT
    expect(nowPositionPercent(now, '2026-07-10', bounds, TZ)).toBeCloseTo((4 / 12) * 100, 5);
  });

  it('uses the festival zone, not the device zone', () => {
    // 03:00Z Jul 11 is 23:00 EDT Jul 10: inside the window.
    const now = Date.UTC(2026, 6, 11, 3, 0);
    expect(nowPositionPercent(now, '2026-07-10', bounds, TZ)).toBeCloseTo((9 / 12) * 100, 5);
  });

  it('keeps the line for a set running past midnight, on the next calendar day', () => {
    const now = Date.UTC(2026, 6, 11, 5, 30); // Jul 11, 01:30 EDT
    expect(nowPositionPercent(now, '2026-07-10', bounds, TZ)).toBeCloseTo((11.5 / 12) * 100, 5);
  });

  it('hides the line after the window closes and before it opens', () => {
    expect(nowPositionPercent(Date.UTC(2026, 6, 11, 7, 0), '2026-07-10', bounds, TZ)).toBeNull(); // 03:00 EDT
    expect(nowPositionPercent(Date.UTC(2026, 6, 10, 15, 0), '2026-07-10', bounds, TZ)).toBeNull(); // 11:00 EDT
  });

  it('returns null without a day date', () => {
    expect(nowPositionPercent(Date.now(), undefined, bounds, TZ)).toBeNull();
  });

  it('places 01:00 on the next calendar date inside a 1200-1560 window', () => {
    const now = Date.UTC(2026, 6, 11, 5, 0); // Jul 11, 01:00 EDT = minute 1500 of Jul 10
    expect(nowPositionPercent(now, '2026-07-10', { minMin: 1200, maxMin: 1560 }, TZ)).toBeCloseTo((300 / 360) * 100, 5);
  });
});

describe('selectCrewWhereabouts status freshness', () => {
  const nowMs = Date.parse('2026-09-04T21:00:00Z');
  const st = (user_id: string, status: 'here' | 'at-stage', updated_at: string, note: string | null = null) => ({
    crew_id: 'c1',
    user_id,
    status,
    target_meeting_point_id: null,
    eta_minutes: null,
    note,
    updated_at,
  });
  const run = (statuses: ReturnType<typeof st>[]) =>
    selectCrewWhereabouts({
      members: [{ userId: 'a', name: 'Ana' }, { userId: 'b', name: 'Ben' }],
      statuses,
      peers: {},
      sos: [],
      meetingPoints: [],
      nowMs,
    });

  it('hides a 5-hour-old status and ranks it after a fresh one', () => {
    const rows = run([st('a', 'here', '2026-09-04T16:00:00Z'), st('b', 'here', '2026-09-04T20:30:00Z')]);
    expect(rows.map((r) => r.userId)).toEqual(['b', 'a']);
    expect(rows[1]!.statusLabel).toBeNull();
    expect(rows[1]!.statusAt).toBeNull();
  });

  it('labels at-stage with the stage name', () => {
    const rows = run([st('a', 'at-stage', '2026-09-04T20:30:00Z', 'Main Stage')]);
    expect(rows[0]!.statusLabel).toBe('At Main Stage');
  });
});

describe('festivalStartCopy', () => {
  const TZ = 'America/New_York';
  // Sunday 2026-12-27 00:00 in New York.
  const SUNDAY = Date.parse('2026-12-27T05:00:00Z');
  const now30 = SUNDAY - 30 * 86_400_000 + 3_600_000;

  it('a date-only festival 30 days out says the count, the date and that times are missing, once each', () => {
    const copy = festivalStartCopy(SUNDAY, false, now30, TZ);
    expect(copy).toEqual({ lead: '30 days', title: 'Sun, Dec 27', body: "Set times aren't out yet." });
    expect(Object.values(copy).join(' ')).not.toMatch(/Starts|In 30/);
  });

  it('a timed festival far out names the first set instead of repeating the day count', () => {
    const first = SUNDAY + 20 * 3_600_000;
    const copy = festivalStartCopy(first, true, now30, TZ);
    expect(copy.body).toBe(`First set Sun ${fmtZonedClock(first, TZ)}`);
  });

  it('counts down within half a day, and shows only the weekday while times are missing', () => {
    const soon = SUNDAY + 20 * 3_600_000;
    expect(festivalStartCopy(soon, true, soon - 3 * 3_600_000, TZ)).toEqual({
      lead: 'in 3 h',
      title: `Starts Sun ${fmtZonedClock(soon, TZ)}`,
    });
    expect(festivalStartCopy(SUNDAY, false, SUNDAY - 3_600_000, TZ)).toEqual({ title: 'Starts Sun' });
  });

  it('counts calendar days in the festival zone, also over a clock change', () => {
    const lead = (start: string, now: string, timed = false) => festivalStartCopy(Date.parse(start), timed, Date.parse(now), TZ).lead;
    // The clocks go back on Nov 7: 00:30 and 01:30 on Oct 31, then 23:30 the evening before.
    expect(lead('2027-11-12T05:00:00Z', '2027-10-31T04:30:00Z')).toBe('12 days');
    expect(lead('2027-11-12T05:00:00Z', '2027-10-31T05:30:00Z')).toBe('12 days');
    expect(lead('2027-11-12T05:00:00Z', '2027-10-31T03:30:00Z')).toBe('13 days');
    // They go forward on Mar 14: 23:30 on Mar 9.
    expect(lead('2027-03-20T04:00:00Z', '2027-03-10T04:30:00Z')).toBe('11 days');
    // Sydney, clocks back on Apr 4: 00:30 on Apr 1 there, still Mar 31 in New York and in UTC.
    expect(festivalStartCopy(Date.parse('2027-04-09T14:00:00Z'), false, Date.parse('2027-03-31T13:30:00Z'), 'Australia/Sydney').lead).toBe('9 days');
    // Cairo, clocks forward at midnight on Apr 30, so that day starts at 01:00: 00:00 and 01:30 on Apr 29.
    const cairo = (now: string) => festivalStartCopy(Date.parse('2027-04-29T22:00:00Z'), false, Date.parse(now), 'Africa/Cairo').lead;
    expect(cairo('2027-04-28T22:00:00Z')).toBe('1 day');
    expect(cairo('2027-04-28T23:30:00Z')).toBe('1 day');
    expect(cairo('2027-04-28T21:30:00Z')).toBe('2 days');
    // A set time does not change the count: 8 PM on Dec 27, seen from the morning before and from that morning.
    expect(lead('2026-12-28T01:00:00Z', '2026-12-26T14:00:00Z', true)).toBe('1 day');
    expect(lead('2026-12-28T01:00:00Z', '2026-12-27T11:00:00Z', true)).toBe('Today');
    // Without a zone it counts in the days of the device.
    expect(festivalStartCopy(new Date(2027, 10, 12).getTime(), false, new Date(2027, 9, 31, 0, 30).getTime()).lead).toBe('12 days');
    expect(festivalStartCopy(new Date(2027, 10, 12).getTime(), false, new Date(2027, 9, 30, 23, 30).getTime()).lead).toBe('13 days');
  });

  it('falls back when no start is known', () => {
    expect(festivalStartCopy(null, false, now30, TZ)).toEqual({ title: 'Not started yet' });
  });
});

describe('fmtMeetingWhen', () => {
  const now = Date.parse('2026-12-23T08:20:00Z');

  it('says the clock once, however far off the meeting is', () => {
    const near = now + 2 * 3_600_000;
    const far = now + 16 * 3_600_000 + 40 * 60_000;
    expect(fmtMeetingWhen(near, now, TZ)).toBe(`${fmtZonedClock(near, TZ)} · in 2 h`);
    expect(fmtMeetingWhen(far, now, TZ)).toBe(`Wed ${fmtZonedClock(far, TZ)}`);
    expect(fmtMeetingWhen(now, now, TZ)).toBe(`${fmtZonedClock(now, TZ)} · now`);
  });
});

describe('whereaboutLine', () => {
  const base = { userId: 'a', name: 'Ari', statusLabel: null, statusAt: null, live: null, liveAt: null, battery: null, lostAt: null, sos: false } as const;
  it('prefers SOS, then live, then the status label', () => {
    expect(whereaboutLine({ ...base, sos: true, live: 'live' })).toBe('Ari · Sent an SOS');
    expect(whereaboutLine({ ...base, live: 'live' })).toBe('Ari · Sharing live location');
    expect(whereaboutLine({ ...base, statusLabel: "I'm here" })).toBe("Ari · I'm here");
    expect(whereaboutLine(base)).toBe('Ari · Location shared');
  });
});

describe('time words in whole minutes', () => {
  const now = Date.parse('2026-12-23T08:20:00Z');
  it.each([
    [0, 'starting now', '0 min left'],
    [1, 'in 1 min', '1 min left'],
    [59, 'in 59 min', '59 min left'],
    [60, 'in 1 h', '1 h left'],
    [61, 'in 1 h 1 min', '1 h 1 min left'],
    [120, 'in 2 h', '2 h left'],
    [190, 'in 3 h 10 min', '3 h 10 min left'],
  ])('%i minutes', (min, startsIn, left) => {
    expect(fmtStartsIn(now + min * 60_000, now, TZ)).toBe(startsIn);
    expect(fmtTimeLeft(now + min * 60_000, now)).toBe(left);
  });
  it('never goes below zero for a set that is over', () => {
    expect(fmtTimeLeft(now - 60_000, now)).toBe('0 min left');
  });
});
