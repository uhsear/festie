import { describe, expect, it } from 'vitest';
import type { FestivalDay, FestivalSet, Priority } from '../types/domain';
import { selectNowNext } from './dayOf';
import { nextLead } from './nextLead';

const NY = 'America/New_York';
const DAYS = [
  { id: 'd0', festivalId: 'f', date: '2026-09-04', createdAt: '' },
  { id: 'd1', festivalId: 'f', date: '2026-09-05', createdAt: '' },
] as FestivalDay[];
// New York is UTC-4 in September.
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 8, day, h + 4, m);
const set = (id: string, startTime: string, endTime = '', dayIndex = 0): FestivalSet => ({
  id, festivalId: 'f', stageId: 's', dayIndex, startTime, endTime, artist: id, createdAt: '', updatedAt: '',
});

const SETS = [
  set('Kilo', '18:00', '18:45'),
  set('Beta', '19:10', '20:25'),
  set('Late', '00:30', '01:30'),
  set('Sat', '14:00', '15:00', 1),
];
const ALL: Record<string, Priority> = { Kilo: 'want-to-see', Beta: 'must', Late: 'maybe', Sat: 'must' };

function lead(nowMs: number, { sets = SETS, picks = ALL as Record<string, Priority> | null, timeZone = NY, days = DAYS } = {}) {
  const found = nextLead(selectNowNext({ sets, days, picks, nowMs, timeZone }), nowMs, timeZone);
  return found && { kind: found.kind, id: found.set.set.id, big: found.big, soon: found.soon, label: found.label };
}

describe('nextLead', () => {
  it('leads with the next pick, also while another pick plays', () => {
    expect(lead(at(4, 18, 30))).toEqual({ kind: 'next', id: 'Beta', big: 'in 40 min', soon: false, label: 'Next for you' });
  });

  it.each([
    [120, 'in 2 h', false],
    [61, 'in 1 h 1 min', false],
    [60, 'in 1 h', false],
    [59, 'in 59 min', false],
    [31, 'in 31 min', false],
    [30, 'in 30 min', true],
    [1, 'in 1 min', true],
  ])('%i minutes ahead reads "%s"', (min, big, soon) => {
    expect(lead(at(4, 19, 10) - min * 60_000, { picks: { Beta: 'must' } })).toMatchObject({ id: 'Beta', big, soon });
  });

  it('turns soon together with the words, whatever the second', () => {
    expect(lead(at(4, 19, 10) - 30 * 60_000 - 59_000)).toMatchObject({ big: 'in 30 min', soon: true });
    expect(lead(at(4, 19, 10) - 20_000)).toMatchObject({ big: 'starting now', soon: true });
  });

  it('moves to the pick after it in the second the next one starts', () => {
    expect(lead(at(4, 19, 10))).toMatchObject({ id: 'Late', big: 'in 5 h 20 min' });
  });

  it('counts a set after midnight as today', () => {
    expect(lead(at(5, 0, 10))).toMatchObject({ kind: 'next', id: 'Late', big: 'in 20 min' });
    expect(lead(at(5, 1, 0))).toEqual({ kind: 'playing', id: 'Late', big: '30 min left', soon: false, label: 'Playing, your pick' });
  });

  it('never leads with a pick of another day', () => {
    expect(lead(at(5, 2))).toBeNull();
    expect(lead(at(4, 12), { picks: { Sat: 'must' } })).toBeNull();
    // From 6 AM on it is Saturday.
    expect(lead(at(5, 6))).toMatchObject({ id: 'Sat', big: 'in 8 h' });
  });

  it('names the weekday and clock from 12 hours on', () => {
    expect(lead(at(4, 6, 30))).toMatchObject({ id: 'Kilo', big: 'in 11 h 30 min' });
    expect(lead(at(4, 6, 0))?.big).toMatch(/^Fri 6:00 PM$/);
  });

  it('takes Must before Want before Maybe at the same minute', () => {
    const sets = [set('c', '20:00', '21:00'), set('b', '20:00', '21:00'), set('a', '20:00', '21:00')];
    expect(lead(at(4, 19), { sets, picks: { c: 'maybe', b: 'want-to-see', a: 'must' } })?.id).toBe('a');
    expect(lead(at(4, 19), { sets, picks: { c: 'maybe', b: 'want-to-see' } })?.id).toBe('b');
  });

  it('leads with the playing pick that ends first when nothing follows', () => {
    const sets = [set('long', '18:00', '20:00'), set('short', '18:10', '19:00')];
    expect(lead(at(4, 18, 45), { sets, picks: { long: 'must', short: 'maybe' } })).toMatchObject({ kind: 'playing', id: 'short', big: '15 min left' });
  });

  it('has no lead for a guest, without picks, before, after, or once every pick is over', () => {
    expect(lead(at(4, 18, 30), { picks: null })).toBeNull();
    expect(lead(at(4, 18, 30), { picks: {} })).toBeNull();
    expect(lead(at(1, 18))).toBeNull();
    expect(lead(at(9, 18))).toBeNull();
    expect(lead(at(4, 21), { picks: { Kilo: 'must', Beta: 'must' } })).toBeNull();
    expect(lead(at(4, 18), { days: [] })).toBeNull();
  });

  it('has no lead for a pick without a time, or one that was taken off the lineup', () => {
    expect(lead(at(4, 18), { sets: [set('Tba', '')], picks: { Tba: 'must', Gone: 'must' } })).toBeNull();
  });

  it('reads the festival clock, not the clock of the phone', () => {
    // The same wall time in Los Angeles is 3 hours later.
    expect(lead(at(4, 18, 30), { timeZone: 'America/Los_Angeles' })).toMatchObject({ id: 'Kilo', big: 'in 2 h 30 min' });
  });

  it('counts real minutes in the night the clocks change', () => {
    // 2026-11-01, 2 AM EDT becomes 1 AM EST: 11:30 PM to 3 AM is 4 h 30 min.
    const days = [{ id: 'd0', festivalId: 'f', date: '2026-10-31', createdAt: '' }] as FestivalDay[];
    const now = Date.UTC(2026, 10, 1, 3, 30);
    expect(lead(now, { days, sets: [set('x', '03:00', '04:00')], picks: { x: 'must' } })?.big).toBe('in 4 h 30 min');
  });
});
