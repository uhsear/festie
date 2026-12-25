import { describe, expect, it } from 'vitest';
import { DAY_COPY } from './dayCopy';

describe('DAY_COPY', () => {
  it('says one and many', () => {
    expect(DAY_COPY.earlier(1)).toBe('Earlier, 1 set');
    expect(DAY_COPY.earlier(12)).toBe('Earlier, 12 sets');
    expect(DAY_COPY.hideEarlier(1)).toBe('Hide 1 earlier set');
    expect(DAY_COPY.hideEarlier(12)).toBe('Hide 12 earlier sets');
    expect(DAY_COPY.dayLine(1, '2 PM')).toBe('1 set, first at 2 PM');
    expect(DAY_COPY.dayLine(7, '2 PM')).toBe('7 sets, first at 2 PM');
    expect(DAY_COPY.more(2)).toBe('2 more');
  });

  it('names one clash, and counts the others only when there are some', () => {
    expect(DAY_COPY.clash(40, 'Papa')).toBe('40 min clash with Papa');
    expect(DAY_COPY.clash(40, 'Papa', 0)).toBe('40 min clash with Papa');
    expect(DAY_COPY.clash(40, 'Papa', 2)).toBe('40 min clash with Papa and 2 more');
    expect(DAY_COPY.clashDay(4, 'Friday')).toBe('4 sets clash on Friday');
    expect(DAY_COPY.alsoPlays('Alpha', 'Saturday')).toBe('Alpha also plays on Saturday');
  });

  it.each([
    [1, '1 min'],
    [59, '59 min'],
    [60, '1 h'],
    [61, '1 h 1 min'],
    [120, '2 h'],
  ])('writes %i minutes as "%s" in every line', (min, span) => {
    expect(DAY_COPY.clash(min, 'Papa')).toBe(`${span} clash with Papa`);
    expect(DAY_COPY.clashUpTo(min)).toBe(`Up to ${span}`);
    expect(DAY_COPY.reminder(min)).toBe(`Reminder, ${span} before`);
  });

  it('has words for a reminder at the start', () => {
    expect(DAY_COPY.reminder(0)).toBe('Reminder, at start');
    expect(DAY_COPY.remindsAt('6:55 PM')).toBe('Reminds you 6:55 PM');
  });

  it('keeps a very long name whole', () => {
    const name = 'Delta & The Long Name Orchestra feat. Someone Else '.repeat(4).trim();
    expect(DAY_COPY.clash(40, name, 1)).toBe(`40 min clash with ${name} and 1 more`);
    expect(DAY_COPY.over(name)).toBe(`${name} is over`);
  });
});
