import { describe, expect, it } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import { clashLine, leadWords, pickMarkLabel, rowLabel, setRowWords, timeRowWords, type RowClash } from './dayRows';
import { setTiming } from './guideWords';

const kilo = makeFestivalSet({ artist: 'Kilo', artists: [{ name: 'Kilo' }], startTime: '18:00', endTime: '18:45', dayIndex: 0 });
const DAYS = [{ date: '2026-09-04' }];
const clash: RowClash = { otherName: 'Papa', overlapMinutes: 40, more: 1, tight: false };

describe('the words of a row', () => {
  it('writes time and stage, and speaks both ends of the time', () => {
    expect(setRowWords(kilo, { stageName: 'Main Stage', locale: 'en-US' })).toEqual({
      name: 'Kilo',
      line: '6–6:45 PM, Main Stage',
      spoken: 'Kilo, 6:00 PM to 6:45 PM, Main Stage',
    });
    expect(setRowWords(kilo, { stageName: 'Main Stage', day: 'Fri', locale: 'en-US' }).line).toBe('Fri 6–6:45 PM, Main Stage');
  });

  it('leaves out what is not known yet', () => {
    const tba = makeFestivalSet({ artist: 'Kilo', artists: [{ name: 'Kilo' }], startTime: '', endTime: '' });
    expect(setRowWords(tba)).toEqual({ name: 'Kilo', line: '', spoken: 'Kilo' });
    expect(setRowWords(tba, { stageName: 'Sub' }).line).toBe('Sub');
    expect(timeRowWords(tba)).toMatchObject({ line: '', time: { time: '', period: '' } });
  });

  it('says late for a set after midnight, once the days are known', () => {
    const late = makeFestivalSet({ artist: 'Kilo', artists: [{ name: 'Kilo' }], startTime: '01:00', endTime: '02:30', dayIndex: 0 });
    const words = setRowWords(late, { stageName: 'Sub', days: DAYS, locale: 'en-US' });
    expect(words.line).toBe('1–2:30 AM, Sub, late');
    expect(words.spoken).toContain('after midnight');
    expect(setRowWords(kilo, { stageName: 'Sub', days: DAYS }).line).not.toContain('late');
  });

  it('puts the start in two lines and keeps the minutes', () => {
    const words = timeRowWords(makeFestivalSet({ ...kilo, startTime: '14:00', endTime: '15:00' }), { stageName: 'Main Stage', locale: 'en-US' });
    expect(words.time).toEqual({ time: '2:00', period: 'PM' });
    expect(words.line).toBe('Until 3 PM, Main Stage');
  });

  it('has no second line on a 24-hour clock', () => {
    const words = timeRowWords(kilo, { stageName: 'Main Stage', locale: 'de-DE' });
    expect(words.time).toEqual({ time: '18:00', period: '' });
    expect(words.line).toBe('Until 18:45, Main Stage');
  });

  it('names a clash, a tight change, the pick and what stands below in one label', () => {
    expect(clashLine(clash)).toBe('40 min clash with Papa and 1 more');
    expect(clashLine({ otherName: 'Gamma', overlapMinutes: 0, more: 0, tight: true })).toBe('Tight change with Gamma');
    expect(rowLabel({ spoken: 'Kilo, Main Stage', pick: 'want-to-see', clash, childrenSpoken: 'Only you' })).toBe(
      'Kilo, Main Stage, your pick: Want, 40 min clash with Papa and 1 more, Only you',
    );
    expect(rowLabel({ spoken: 'Kilo' })).toBe('Kilo');
  });
});

describe('the label of the pick sign', () => {
  it('says the pick and its state', () => {
    expect(pickMarkLabel('Kilo', { current: 'want-to-see' })).toBe('Kilo, your pick: Want. Change');
    expect(pickMarkLabel('Kilo', { current: null })).toBe('Pick Kilo');
    // Taken away without signal.
    expect(pickMarkLabel('Kilo', { current: null, sync: 'queued' })).toBe('Pick Kilo, waiting to sync');
    expect(pickMarkLabel('Kilo', { current: 'must', sync: 'queued' })).toBe('Kilo, your pick: Must, waiting to sync. Change');
    expect(pickMarkLabel('Kilo', { current: 'must', sync: 'failed' })).toBe('Kilo, your pick: Must, not saved. Change');
  });
});

describe('the words of the lead', () => {
  const T = (h: number, m: number) => Date.UTC(2026, 8, 4, h, m);
  const start = T(19, 10);
  const lead = { label: 'Next for you', big: 'in 40 min', set: { set: kilo, start, end: T(20, 25), priority: 'must' as const } };
  const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  const words = (nowMs: number, metres: number | null) =>
    leadWords(lead, {
      name: 'Kilo',
      stageName: 'Forest Stage',
      clock,
      timing: metres === null ? null : setTiming(metres, nowMs, { startMs: start, endMs: lead.set.end }, T(28, 0)),
    });

  it('speaks the block as one line', () => {
    expect(words(T(18, 30), null)).toEqual({
      leaveNow: false,
      timing: null,
      spoken: 'Next for you: Kilo at Forest Stage, in 40 min. Open Now and Next.',
    });
    expect(leadWords(lead, { name: 'Kilo', clock }).spoken).toBe('Next for you: Kilo, in 40 min. Open Now and Next.');
  });

  it('says leave now from the minute that has nothing to spare, and not before', () => {
    // 300 m with the detour are 390 m: 312 s on foot, so there in the sixth minute.
    const minutes = [4, 5, 6, 7, 8].map((left) => words(start - left * 60_000, 300));
    expect(minutes.map((w) => w.leaveNow)).toEqual([true, true, true, false, false]);
    expect(minutes[0]!.timing).toBe('About 2 min late. Kilo starts 19:10');
    expect(minutes[0]!.spoken).toContain('in 40 min, leave now.');
  });

  it('never says leave now for a set that plays', () => {
    expect(words(start + 60_000, 300)).toMatchObject({ leaveNow: false, timing: 'Kilo is on now. There by about 19:17' });
  });
});
