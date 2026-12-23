import { describe, expect, it } from 'vitest';
import type { ManageActivityEntry } from '../services/organizer';
import { activityTargetName, activityTime, groupActivityByDay } from './manageActivity';

const now = new Date(2026, 10, 15, 12).getTime();
const at = (day: number, hour = 9) => new Date(2026, 10, day, hour).toISOString();
const entry = (id: string, createdAt: string, details: ManageActivityEntry['details'] = null): ManageActivityEntry => ({
  id,
  action: 'festival.published',
  targetType: 'festival',
  targetId: 'f1',
  createdAt,
  actor: 'Alex',
  details,
});

describe('groupActivityByDay', () => {
  it('heads Today, Yesterday, an older date and an invalid date, keeping the order', () => {
    const groups = groupActivityByDay(
      [entry('a', at(15, 11)), entry('b', at(15, 0)), entry('c', at(14, 23)), entry('d', at(9)), entry('e', 'nope')],
      now,
    );
    const older = new Date(2026, 10, 9).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    expect(groups.map((g) => [g.heading, g.items.map((i) => i.entry.id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Yesterday', ['c']],
      [older, ['d']],
      ['Earlier', ['e']],
    ]);
    expect(groups[0]!.items[0]!.ms).toBe(Date.parse(at(15, 11)));
    expect(groups[3]!.items[0]!.ms).toBeNaN();
  });

  it('returns no groups for no entries', () => {
    expect(groupActivityByDay([], now)).toEqual([]);
  });
});

describe('activity row text', () => {
  it('takes the target name only from a text detail', () => {
    expect(activityTargetName(entry('a', at(15), { name: 'Fest' }))).toBe('Fest');
    expect(activityTargetName(entry('a', at(15), { name: 7 }))).toBe('');
    expect(activityTargetName(entry('a', at(15)))).toBe('');
  });

  it('formats the time with its zone', () => {
    const ms = Date.parse(at(15));
    expect(activityTime(ms)).toBe(new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }));
  });
});
