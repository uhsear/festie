import { describe, expect, it } from 'vitest';
import type { WrapResponse } from '@festie/shared/types';
import { decideOpenOnCrew } from './wrapTab';

const wrap = ({ memberCount = 2, picked = false, date = '2020-06-01' } = {}) =>
  ({
    festival: { id: 'f', name: 'F', timeZone: 'America/New_York', days: [{ date, label: 'Day 1' }] },
    planned: picked ? [{ setId: 's', artist: 'A', priority: 'must', dayIndex: 0, stageId: null, caught: null, rating: null }] : [],
    topSets: [],
    allRatings: [],
    stats: { totalRated: 0, totalHours: 0 },
    crew: { id: 'c', name: 'C', memberCount },
  }) as unknown as WrapResponse;

describe('decideOpenOnCrew', () => {
  it('opens on Crew when there are no personal cards and the crew has two or more', () => {
    expect(decideOpenOnCrew(null, wrap())).toBe(true);
  });

  it('stays on Mine for a crew of one, or when there are cards', () => {
    expect(decideOpenOnCrew(null, wrap({ memberCount: 1 }))).toBe(false);
    expect(decideOpenOnCrew(null, wrap({ picked: true }))).toBe(false);
  });

  it('keeps the first answer when a refetch brings different cards', () => {
    expect(decideOpenOnCrew(true, wrap({ picked: true }))).toBe(true);
    expect(decideOpenOnCrew(false, wrap())).toBe(false);
  });

  it('waits for the wrap to unlock before it decides', () => {
    expect(decideOpenOnCrew(null, wrap({ date: '2999-06-01' }))).toBeNull();
  });
});
