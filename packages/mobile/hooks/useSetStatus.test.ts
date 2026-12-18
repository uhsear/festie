import { describe, expect, it, vi } from 'vitest';
import type { Festival, FestivalDay, FestivalSet } from '@festie/shared/types';
import { statusKey } from './useSetStatus';

// useNow.ts imports react-native at module scope; this package's node tests cannot parse the real one.
vi.mock('react-native', () => ({
  AppState: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
}));

const TZ = 'America/New_York';
const days = [{ id: 'd1', festivalId: 'f', date: '2027-02-06', label: 'Sat', createdAt: '', updatedAt: '' }] as FestivalDay[];
const festival = { id: 'f', startDate: '2027-02-06', endDate: '2027-02-06', timeZone: TZ } as unknown as Festival;
const set = (startTime: string, endTime: string) =>
  ({ id: 's', festivalId: 'f', stageId: 'st', dayIndex: 0, startTime, endTime, artist: 'A', createdAt: '', updatedAt: '' }) as FestivalSet;
const at = (hhmm: string) => Date.parse(`2027-02-06T${hhmm}:00-05:00`);
const key = (s: FestivalSet, nowMs: number) => statusKey(s, nowMs, days, TZ, festival);

describe('statusKey', () => {
  it('stays the same across minutes for a set that is hours away', () => {
    const s = set('23:00', '23:59');
    expect(key(s, at('12:00'))).toBe(key(s, at('12:01')));
    expect(key(s, at('12:00'))).toBe(key(s, at('12:10')));
  });

  it('stays the same across minutes for an ended set', () => {
    const s = set('10:00', '11:00');
    expect(key(s, at('13:00'))).toBe(key(s, at('13:01')));
  });

  it('changes each minute inside the "In Nm" window', () => {
    const s = set('20:00', '21:00');
    expect(key(s, at('19:40'))).not.toBe(key(s, at('19:41')));
  });

  it('changes when a set goes live and as its progress moves', () => {
    const s = set('20:00', '21:00');
    expect(key(s, at('19:59'))).not.toBe(key(s, at('20:01')));
    expect(key(s, at('20:10'))).not.toBe(key(s, at('20:12')));
  });

  it('changes for an ended set when the festival stops being live', () => {
    const s = set('10:00', '11:00');
    const during = statusKey(s, at('13:00'), days, TZ, festival);
    const after = statusKey(s, Date.parse('2027-02-09T13:00:00-05:00'), days, TZ, festival);
    expect(during).not.toBe(after);
  });
});
