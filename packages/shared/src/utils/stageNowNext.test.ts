import { describe, expect, it } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import { stageNowNext } from './stageNowNext';

const days = [{ date: '2026-06-19' }, { date: '2026-06-20' }];
const timeZone = 'UTC';
const set = (id: string, startTime: string, endTime: string, dayIndex = 0, stageId = 'stage-1') =>
  makeFestivalSet({ id, stageId, dayIndex, startTime, endTime });
const at = (iso: string) => Date.parse(`${iso}Z`);
const ids = (sets: ReturnType<typeof set>[], now: string) => {
  const r = stageNowNext({ stageId: 'stage-1', sets, days, nowMs: at(now), timeZone });
  return [r.now?.set.id ?? null, r.next?.set.id ?? null];
};

const two = [set('b', '16:00', '17:00'), set('a', '14:00', '15:00')];

describe('stageNowNext', () => {
  it('returns the set playing and the one after it', () => {
    expect(ids(two, '2026-06-19T14:30:00')).toEqual(['a', 'b']);
  });

  it('returns only next between sets', () => {
    expect(ids(two, '2026-06-19T15:30:00')).toEqual([null, 'b']);
  });

  it('reaches tomorrow for the next set', () => {
    expect(ids([...two, set('c', '14:00', '15:00', 1)], '2026-06-19T18:00:00')).toEqual([null, 'c']);
  });

  it('returns nothing once the last set is over', () => {
    expect(ids(two, '2026-06-19T17:00:00')).toEqual([null, null]);
  });

  it('returns nothing when no set is timed', () => {
    expect(ids([set('a', '', '')], '2026-06-19T14:30:00')).toEqual([null, null]);
  });

  it('ignores another stage', () => {
    const other = set('x', '14:00', '15:00', 0, 'stage-2');
    expect(ids([other, ...two], '2026-06-19T15:30:00')).toEqual([null, 'b']);
  });

  it('keeps a set playing past midnight', () => {
    expect(ids([set('late', '23:00', '01:00')], '2026-06-20T00:30:00')).toEqual(['late', null]);
  });
});
