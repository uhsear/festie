import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FestivalDay, FestivalSet, Stage } from '../types/domain';
import { alsoPlaysSlots } from './alsoPlays';
import { calendarDaysUntil, dateKeyAt, dayOfStart } from './calendarDays';
import { slotHeading } from './crewPlan';
import { festivalStartCopy, fmtZonedDayClock } from './dayOf';
import { buildPicksIcsEvents } from './ics';
import { lineupSetWhen } from './lineup';
import { formatSetWhen } from './scheduleFormat';
import { describeSetMove } from './setMoves';
import { getSetTimeBounds } from './setStatus';

const ZONES = ['UTC', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata'];
const HOUR = 3_600_000;

const day = (date: string, label?: string) => ({ id: date, festivalId: 'f', date, label, createdAt: '', updatedAt: '' }) as FestivalDay;
const mk = (id: string, startTime: string, endTime: string, dayIndex = 0) =>
  ({ id, festivalId: 'f', artist: 'After Dark', stageId: 'st', dayIndex, startTime, endTime }) as FestivalSet;
const dateIn = (ms: number, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(ms);

afterEach(() => vi.unstubAllEnvs());

describe('the date of a set after midnight', () => {
  const days = [day('2026-12-30', 'Wednesday'), day('2026-12-31', 'Thursday')];
  const late = mk('late', '00:30', '02:00');

  it.each(ZONES)('is the day it really starts, on every screen, on a device in %s', (device) => {
    vi.stubEnv('TZ', device);
    for (const timeZone of ZONES) {
      const { startMs } = getSetTimeBounds(late, days, timeZone)!;
      expect(fmtZonedDayClock(startMs, timeZone)).toBe('Thu 12:30 AM');
      expect(dayOfStart(days[0]!, late.startTime).date).toBe(dateIn(startMs, timeZone));
      expect(alsoPlaysSlots(mk('other', '20:00', '21:00'), [late], { days, timeZone, nowMs: startMs - HOUR })[0]).toMatchObject({
        when: 'Thu 12:30 AM',
        day: 'Thu',
      });
      const [event] = buildPicksIcsEvents({
        festival: { id: 'f', name: 'Fest', timeZone, days },
        sets: [{ ...late, date: '2026-12-30' }],
        stages: [],
        picks: { late: 'must' },
        origin: 'festie.us',
      } as unknown as Parameters<typeof buildPicksIcsEvents>[0]).events;
      expect(event!.dtstart).toBe(new Date(startMs).toISOString().replace(/[-:]|\.\d+/g, ''));
    }
    expect(formatSetWhen(late, days, null)).toBe('Thursday, Dec 31 · 12:30–2 AM');
    expect(lineupSetWhen(late, days, [{ id: 'st', name: 'River' } as Stage])).toBe('Thursday · 12:30 AM · River');
    expect(slotHeading({ startTime: '00:30', groups: [{ set: late }] }, [{ ...days[0]!, dayIndex: 0 }])).toBe('Thursday · 12:30 AM');
    const moved = { startTime: '22:00', movedAt: '2026-12-29T00:00:00Z', movedFrom: { dayIndex: 0, stageId: 'st', start: '00:30', end: '02:00' } };
    const notice = describeSetMove(moved as Parameters<typeof describeSetMove>[0], {
      days,
      stageName: () => 'River',
      nowMs: Date.parse('2026-12-29T01:00:00Z'),
    });
    expect(notice).toMatchObject({ line: 'Moved from Thu 12:30 AM, River', a11y: 'Moved from Thursday 12:30 AM, River' });
  });

  it('starts the night at 6 AM and leaves a set of the day alone', () => {
    expect(formatSetWhen(mk('a', '05:59', '07:00'), days, null)).toBe('Thursday, Dec 31 · 5:59–7 AM');
    expect(formatSetWhen(mk('a', '06:00', '07:00'), days, null)).toBe('Wednesday, Dec 30 · 6–7 AM');
    expect(formatSetWhen(mk('a', '23:30', '01:00'), days, null)).toBe('Wednesday, Dec 30 · 11:30 PM–1 AM');
    expect(dayOfStart(days[0]!, null)).toBe(days[0]);
  });

  it('names the next day for any label, over a month, a year and a clock change', () => {
    const next = (date: string, label?: string) => {
      const { date: d, label: l } = dayOfStart(day(date, label), '00:30');
      return [d, l];
    };
    expect(next('2026-12-31', 'Day 2')).toEqual(['2027-01-01', 'Friday']);
    expect(next('2026-12-30', 'Wed')).toEqual(['2026-12-31', 'Thu']);
    expect(next('2026-12-30')).toEqual(['2026-12-31', 'Thursday']);
    // New York changes its clocks in these two nights.
    expect(next('2027-03-13', 'Saturday')).toEqual(['2027-03-14', 'Sunday']);
    expect(next('2027-11-06', 'Saturday')).toEqual(['2027-11-07', 'Sunday']);
    // A day without a date has no next day to name.
    expect(next('', 'Saturday')).toEqual(['', 'Saturday']);
  });
});

describe('the days until a festival', () => {
  // First set: Wednesday, Dec 30, 6 PM on the clock of the festival.
  const startIn = (timeZone: string) => getSetTimeBounds(mk('a', '18:00', '19:00'), [day('2026-12-30')], timeZone)!.startMs;

  it.each(ZONES)('counts dates, not hours, in %s', (timeZone) => {
    const start = startIn(timeZone);
    const lead = (hoursBefore: number) => festivalStartCopy(start, true, start - hoursBefore * HOUR, timeZone).lead;
    expect(lead(5 * 24 + 11)).toBe('5 days'); // Friday, Dec 25, 7 AM
    expect(lead(5 * 24 - 3)).toBe('5 days'); // the same day, 9 PM
    expect(lead(35)).toBe('1 day'); // Tuesday, 7 AM
    expect(lead(25)).toBe('1 day'); // Tuesday, 5 PM
    expect(lead(19)).toBe('1 day'); // Tuesday, 11 PM
    expect(lead(13.5)).toBe('Today'); // Wednesday, 4:30 AM
    expect(lead(3)).toBe('in 3 h');
  });

  it('counts the same over a clock change', () => {
    const at = (iso: string) => Date.parse(iso);
    const NY = 'America/New_York';
    // Forward on Mar 14, 2027: 11:30 PM on Mar 13 and 12:30 AM on Mar 14.
    expect(calendarDaysUntil('2027-03-15', at('2027-03-14T04:30:00Z'), NY)).toBe(2);
    expect(calendarDaysUntil('2027-03-15', at('2027-03-14T05:30:00Z'), NY)).toBe(1);
    // Back on Nov 7, 2027: 11:30 PM on Nov 6, 12:30 AM and 11:30 PM on Nov 7.
    expect(calendarDaysUntil('2027-11-08', at('2027-11-07T03:30:00Z'), NY)).toBe(2);
    expect(calendarDaysUntil('2027-11-08', at('2027-11-07T04:30:00Z'), NY)).toBe(1);
    expect(calendarDaysUntil('2027-11-08', at('2027-11-08T04:30:00Z'), NY)).toBe(1);
    expect(calendarDaysUntil('2027-11-08', at('2027-11-08T05:30:00Z'), NY)).toBe(0);
  });

  it.each(ZONES)('reads the date of an instant in the zone, and on a device in %s without one', (zone) => {
    const ms = Date.parse('2026-12-30T20:00:00Z');
    expect(dateKeyAt(ms, zone)).toBe(dateIn(ms, zone));
    vi.stubEnv('TZ', zone);
    expect(dateKeyAt(ms)).toBe(dateIn(ms, zone));
  });
});
