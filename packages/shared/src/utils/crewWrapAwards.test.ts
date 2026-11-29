import { describe, it, expect } from 'vitest';
import { crewAwardLabel } from '../constants/copy';
import { crewAwardRows } from './crewWrapAwards';

describe('crewAwardLabel', () => {
  it('words each kind with singular and plural counts', () => {
    expect(crewAwardLabel('most_picks', 31)).toBe('Planned the most sets, 31 sets');
    expect(crewAwardLabel('rides', 1)).toBe('Offered rides, 1 ride');
    expect(crewAwardLabel('packing', 3)).toBe('Packed for the crew, 3 items');
  });

  it('gives null for an unknown kind, including names on Object.prototype', () => {
    expect(crewAwardLabel('first_to_drop', 2)).toBeNull();
    expect(crewAwardLabel('constructor', 2)).toBeNull();
  });
});

describe('crewAwardRows', () => {
  const awards = [
    { userId: 'a', name: 'Amy', kind: 'most_picks', count: 6 },
    { userId: 'b', name: 'Bo', kind: 'brand_new_kind', count: 2 },
    { userId: 'me', name: 'Sam', kind: 'polls', count: 2 },
  ];

  it('puts the viewer first as "You" and drops kinds it cannot word', () => {
    expect(crewAwardRows(awards, 'me')).toEqual([
      { userId: 'me', name: 'You', label: 'Ran the polls, 2 polls' },
      { userId: 'a', name: 'Amy', label: 'Planned the most sets, 6 sets' },
    ]);
  });

  it('lifts only the viewer, not a member whose name is "You"', () => {
    const rows = crewAwardRows([
      { userId: 'a', name: 'You', kind: 'most_picks', count: 6 },
      { userId: 'me', name: 'Sam', kind: 'polls', count: 2 },
    ], 'me');
    expect(rows.map((r) => r.userId)).toEqual(['me', 'a']);
  });

  it('is empty when awards are absent or empty', () => {
    expect(crewAwardRows(undefined, 'me')).toEqual([]);
    expect(crewAwardRows([], 'me')).toEqual([]);
  });
});
