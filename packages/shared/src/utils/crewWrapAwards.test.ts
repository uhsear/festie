import { describe, it, expect } from 'vitest';
import { crewAwardLabel } from '../constants/copy';
import { crewAwardRows } from './crewWrapAwards';

describe('crewAwardLabel', () => {
  it('words each kind with singular and plural counts', () => {
    const kinds = ['most_must_sees', 'most_picks', 'most_loved', 'meeting_points', 'polls', 'packing', 'rides'];
    expect(kinds.map((k) => crewAwardLabel(k, 1))).toEqual([
      '1 must-see', '1 set planned', '1 set rated Good or Fire', '1 meeting point set', '1 poll started', '1 item packed', '1 ride offered',
    ]);
    expect(kinds.map((k) => crewAwardLabel(k, 3))).toEqual([
      '3 must-sees', '3 sets planned', '3 sets rated Good or Fire', '3 meeting points set', '3 polls started', '3 items packed', '3 rides offered',
    ]);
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
      { userId: 'me', name: 'You', label: '2 polls started' },
      { userId: 'a', name: 'Amy', label: '6 sets planned' },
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
