import { describe, expect, it } from 'vitest';
import { toFormFestival } from './festivalFormMapper';

const full = {
  id: 'fk-2026',
  name: 'Festival K',
  location: 'Orlando',
  startDate: '2026-05-01',
  endDate: '2026-05-02',
  slug: 'fk',
  updatedAt: '2026-04-01T00:00:00Z',
  stages: [
    { id: 's1', name: 'Main', color: '#fff', order: 1 },
    { id: 's2', name: 'Tent', color: '#000' },
  ],
  days: [
    {
      id: 'd1',
      label: 'Fri',
      date: '2026-05-01',
      sets: [
        { id: 'a', artist: 'Zed', stageId: 's2', startTime: '20:00' },
        { id: 'b', artist: 'Amy', stageId: 's1', startTime: '22:00' },
        { id: 'c', artist: 'Bob', stageId: 's1', startTime: '21:00' },
      ],
    },
    { date: '2026-05-02' },
  ],
};

describe('toFormFestival', () => {
  it('keeps festival fields, null time zone and extra stage fields', () => {
    const form = toFormFestival({ ...full, timeZone: null } as never);
    expect(form).toMatchObject({ id: 'fk-2026', name: 'Festival K', slug: 'fk', timeZone: null });
    expect(form.stages).toBe(full.stages);
    expect(form.stages?.[0]).toHaveProperty('order', 1);
  });

  it('sorts sets by stage then start time and fills missing day fields', () => {
    const form = toFormFestival(full as never);
    expect(form.days?.[0]?.sets.map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect(form.days?.[1]).toEqual({ id: 'day-1', label: '', date: '2026-05-02', sets: [] });
  });

  it('tolerates a detail without stages or days', () => {
    expect(toFormFestival({ name: 'x' } as never)).toEqual({ name: 'x', stages: [], days: [] });
  });
});
