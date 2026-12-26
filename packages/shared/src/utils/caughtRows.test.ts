import { describe, expect, it } from 'vitest';
import type { WrapResponse } from '../types/wrap';
import { applyRating, caughtCountLine, caughtRowWords, dayOpensFirst, ratedLine, rateWhen, startDayLabel } from './caughtRows';

const days = [
  { date: '2027-04-22', label: 'Thursday' },
  { date: '2027-04-23', label: null },
];
const row = { setId: 'a', artist: 'Tango', stageName: 'The Neon Garden Pavilion', dayIndex: 0, startTime: '15:00', endTime: '16:10' };

describe('caughtRowWords', () => {
  it('leads with the name, then the time and the stage', () => {
    expect(caughtRowWords(row, days)).toEqual({
      name: 'Tango',
      line: '3–4:10 PM, The Neon Garden Pavilion',
      spoken: 'Tango, 3:00 PM to 4:10 PM, The Neon Garden Pavilion',
    });
  });

  it('leaves out what is not known', () => {
    expect(caughtRowWords({ setId: 'a', artist: null, stageName: null, dayIndex: null, startTime: null, endTime: null }, days)).toEqual({
      name: 'Unknown artist',
      line: '',
      spoken: 'Unknown artist',
    });
  });

  it('says late for a set after midnight, which stands under the day before', () => {
    expect(caughtRowWords({ ...row, startTime: '00:30', endTime: '01:30' }, days).line).toBe('12:30–1:30 AM, The Neon Garden Pavilion, late');
  });
});

describe('applyRating', () => {
  const wrap = { planned: [{ setId: 'a', rating: null }, { setId: 'b', rating: 2 }], caughtExtra: [{ setId: 'x', rating: 3 }] } as unknown as WrapResponse;
  it('changes one set and leaves the others, picked or added', () => {
    expect(applyRating(wrap, 'a', 5).planned.map((s) => s.rating)).toEqual([5, 2]);
    expect(applyRating(wrap, 'x', null)).toMatchObject({ planned: wrap.planned, caughtExtra: [{ setId: 'x', rating: null }] });
  });
});

describe('caughtCountLine', () => {
  it('counts only what is left to mark, then what was seen and missed', () => {
    expect(caughtCountLine({ saw: 4, skipped: 1, toMark: 3 })).toBe('3 to mark');
    expect(caughtCountLine({ saw: 4, skipped: 0, toMark: 0 })).toBe('4 seen');
    expect(caughtCountLine({ saw: 0, skipped: 0, toMark: 0 })).toBe('');
  });
});

describe('dayOpensFirst', () => {
  const day = (...started: boolean[]) => ({ rows: started.map((s) => ({ started: s })) });
  it('opens the days that have begun and folds the ones to come', () => {
    const list = [day(true, true), day(true, false), day(false)];
    expect(list.map((_, i) => dayOpensFirst(list, i))).toEqual([true, true, false]);
  });

  it('opens the first day when none has begun', () => {
    const list = [day(false), day(false)];
    expect(list.map((_, i) => dayOpensFirst(list, i))).toEqual([true, false]);
  });
});

describe('rateWhen', () => {
  it('names the short day and the time range', () => {
    expect(rateWhen({ dayIndex: 0, startTime: '14:00', endTime: '15:00' }, days)).toBe('Thu 2–3 PM');
    expect(rateWhen({ dayIndex: 1, startTime: '14:00', endTime: null }, days)).toBe('Fri 2 PM');
    expect(rateWhen({ dayIndex: 5, startTime: '14:00', endTime: null }, days)).toBe('Day 6 2 PM');
    expect(rateWhen({ dayIndex: null, startTime: null, endTime: null }, days)).toBe('');
  });

  it('names the day a set after midnight starts on, not the day of its list', () => {
    expect(rateWhen({ dayIndex: 0, startTime: '00:30', endTime: '02:00' }, days)).toBe('Fri 12:30–2 AM');
    expect(rateWhen({ dayIndex: 1, startTime: '00:30', endTime: '02:00' }, days)).toBe('Sat 12:30–2 AM');
    expect(startDayLabel({ dayIndex: 0, startTime: '23:30' }, days)).toBe('Thu');
  });
});

describe('ratedLine', () => {
  const rated = (...on: (number | null)[]) => on.map((dayIndex) => ({ dayIndex }));
  it('says how many sets of which day are on the list', () => {
    expect(ratedLine(rated(0, 0, 0, 0), days)).toBe('Four sets from Thursday are on your list.');
    expect(ratedLine(rated(1), days)).toBe('One set from Day 2 is on your list.');
  });

  it('leaves the day out when there are several, and writes large numbers as digits', () => {
    expect(ratedLine(rated(1, 0), days)).toBe('Two sets are on your list.');
    expect(ratedLine(rated(...Array<number>(1000).fill(0)), days)).toBe('1,000 sets from Thursday are on your list.');
  });
});
