import { describe, expect, it } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import type { Festival, FestivalDay } from '../types/domain';
import { parseStatusKey, statusKey } from './cardSetStatus';

const TZ = 'America/New_York';
const days = [{ id: 'd1', festivalId: 'f', date: '2027-02-06', createdAt: '', updatedAt: '' }] as FestivalDay[];
const festival = { id: 'f', startDate: '2027-02-06', endDate: '2027-02-06', timeZone: TZ } as unknown as Festival;
const at = (hhmm: string, date = '2027-02-06') => Date.parse(`${date}T${hhmm}:00-05:00`);
const read = (startTime: string, endTime: string, nowMs: number) =>
  parseStatusKey(statusKey(makeFestivalSet({ dayIndex: 0, startTime, endTime }), nowMs, days, TZ, festival));

describe('statusKey and parseStatusKey', () => {
  it('round-trips a live set with its progress in whole percents', () => {
    expect(read('20:00', '21:00', at('20:20'))).toMatchObject({ status: 'live', progress: 0.33, festivalLive: false });
  });

  it('round-trips the countdown label', () => {
    expect(read('20:00', '21:00', at('19:40'))).toEqual({ status: 'soon', label: 'In 20m', progress: 0, festivalLive: false });
  });

  it('says whether the festival is live only for an ended set', () => {
    expect(read('10:00', '11:00', at('13:00'))).toMatchObject({ status: 'past', festivalLive: true });
    expect(read('10:00', '11:00', at('13:00', '2027-02-09'))).toMatchObject({ status: 'past', festivalLive: false });
    expect(read('23:00', '23:59', at('13:00'))).toMatchObject({ status: 'later', festivalLive: false });
  });
});
