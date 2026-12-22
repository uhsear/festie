import { describe, it, expect } from 'vitest';
import { setMatchesSearch, setSearchMatcher, searchOtherDays } from './setSearch';
import type { FestivalSet, Stage } from '../types/domain';

const stages: Stage[] = [
  { id: 's1', name: 'Main Stage', festivalId: 'f1', createdAt: '', updatedAt: '' },
  { id: 's2', name: 'Circuit Grounds', festivalId: 'f1', createdAt: '', updatedAt: '' },
];

function mk(id: string, over: Partial<FestivalSet>): FestivalSet {
  return {
    id,
    festivalId: 'f1',
    stageId: 's1',
    startTime: '20:00',
    endTime: '21:00',
    dayIndex: 0,
    createdAt: '',
    updatedAt: '',
    ...over,
  };
}

describe('setMatchesSearch', () => {
  it('matches the billed display name', () => {
    const named = mk('d', { displayName: 'Skull Machine (A x B)', artists: [{ name: 'A' } as never] });
    expect(setMatchesSearch(named, 'skull', stages)).toBe(true);
  });

  it('ignores accents on both query and target', () => {
    const acc = mk('x', { artist: 'Bacardí', artists: [{ name: 'Zoë' } as never] });
    const st: Stage[] = [{ ...stages[0]!, name: 'Menü Hall' }];
    expect(setMatchesSearch(acc, 'bacardi', st)).toBe(true);
    expect(setMatchesSearch(acc, 'BACARDÍ', st)).toBe(true);
    expect(setMatchesSearch(acc, 'zoe', st)).toBe(true);
    expect(setMatchesSearch(acc, 'menu', st)).toBe(true);
  });

  it('folds letters NFD leaves alone, and ignores punctuation and the B2B separator word', () => {
    const orjan = mk('o', { artist: 'Ørjan Nilsen' });
    const aeon = mk('ae', { artist: 'Æon Flux' });
    const dr = mk('dr', { artist: 'Dr. Strangelove & The Orchestra' });
    const b2b = mk('b', { artist: 'ILLENIUM B2B SLANDER', artists: [{ name: 'ILLENIUM' }, { name: 'SLANDER' }] });
    expect(setMatchesSearch(orjan, 'orjan', stages)).toBe(true);
    expect(setMatchesSearch(orjan, 'Ørjan', stages)).toBe(true);
    expect(setMatchesSearch(aeon, 'aeon', stages)).toBe(true);
    expect(setMatchesSearch(aeon, 'Æon', stages)).toBe(true);
    expect(setMatchesSearch(dr, 'dr strangelove', stages)).toBe(true);
    expect(setMatchesSearch(b2b, 'illenium slander', stages)).toBe(true);
    expect(setMatchesSearch(b2b, 'illenium b2b', stages)).toBe(true);
    expect(setMatchesSearch(orjan, 'nilsen ørjan', stages)).toBe(false);
  });

  it('keeps a punctuation-only query from matching every set', () => {
    expect(setMatchesSearch(mk('p', { artist: 'Daft Punk' }), '&', stages)).toBe(false);
    expect(setMatchesSearch(mk('p', { artist: 'Above & Beyond' }), '&', stages)).toBe(true);
  });

  it('treats punctuation as a word break or nothing, so spaced and joined spellings both match', () => {
    expect(setMatchesSearch(mk('j', { artist: 'Jay-Z' }), 'jay z', stages)).toBe(true);
    expect(setMatchesSearch(mk('j', { artist: 'Jay Z' }), 'jay-z', stages)).toBe(true);
    expect(setMatchesSearch(mk('a', { artist: 'Above&Beyond' }), 'above beyond', stages)).toBe(true);
    expect(setMatchesSearch(mk('d', { artist: "Don't Stop" }), 'dont stop', stages)).toBe(true);
  });

  const set = mk('a', { artist: 'Daft Punk' });

  it('matches case-insensitively and ignores surrounding whitespace', () => {
    expect(setMatchesSearch(set, 'DAFT', stages)).toBe(true);
    expect(setMatchesSearch(set, '  punk  ', stages)).toBe(true);
    expect(setMatchesSearch(set, 'justice', stages)).toBe(false);
  });

  it('matches every set for an empty or whitespace-only query', () => {
    expect(setMatchesSearch(set, '', stages)).toBe(true);
    expect(setMatchesSearch(set, '   ', stages)).toBe(true);
  });

  it('matches any B2B artist name', () => {
    const b2b = mk('b', { artist: undefined, artists: [{ name: 'Bob Moses' }, { name: 'Lane 8' }] });
    expect(setMatchesSearch(b2b, 'lane', stages)).toBe(true);
    expect(setMatchesSearch(b2b, 'moses', stages)).toBe(true);
    expect(setMatchesSearch(b2b, 'kaskade', stages)).toBe(false);
  });

  it('matches the stage name', () => {
    const onCircuit = mk('c', { artist: 'Someone', stageId: 's2' });
    expect(setMatchesSearch(onCircuit, 'circuit', stages)).toBe(true);
    expect(setMatchesSearch(onCircuit, 'main', stages)).toBe(false);
  });

  it('does not match an unknown stage', () => {
    expect(setMatchesSearch(mk('d', { artist: 'X', stageId: 'nope' }), 'stage', stages)).toBe(false);
  });

  it('builds one matcher that filters a whole list, and keeps every set for a blank query', () => {
    const b2b = mk('b', { artist: undefined, artists: [{ name: 'Illenium' }, { name: 'Slander' }], stageId: 's2' });
    const solo = mk('s', { artist: undefined, artists: [{ name: 'Slander' }] });
    const found = (query: string) => [set, b2b, solo].filter(setSearchMatcher(query, stages)).map((s) => s.id);
    expect(found('slander')).toEqual(['b', 's']);
    expect(found('illenium slander')).toEqual(['b']);
    expect(found('main')).toEqual(['a', 's']);
    expect(found(' ')).toEqual(['a', 'b', 's']);
  });
});

describe('searchOtherDays', () => {
  const sets = [
    mk('fri', { artist: 'Kaskade', dayIndex: 0 }),
    mk('sun-late', { artist: 'Kaskade b2b Deadmau5', dayIndex: 2, startTime: '01:00' }),
    mk('sun-tba', { artist: 'Kaskade (secret)', dayIndex: 2, startTime: '' }),
    mk('sun-early', { artist: 'Kaskade', dayIndex: 2, startTime: '22:00' }),
    mk('sat', { artist: 'kaskade', dayIndex: 1, stageId: 's2' }),
    mk('sat-other', { artist: 'Zedd', dayIndex: 1 }),
  ];

  it('groups matches on other days by ascending day, excluding the selected day', () => {
    const groups = searchOtherDays(sets, 'kaskade', 0, stages);
    expect(groups.map((g) => g.dayIndex)).toEqual([1, 2]);
    expect(groups[0]!.sets.map((s) => s.id)).toEqual(['sat']);
  });

  it('sorts within a day by festival start time, with TBA last', () => {
    const sunday = searchOtherDays(sets, 'kaskade', 0, stages).find((g) => g.dayIndex === 2)!;
    expect(sunday.sets.map((s) => s.id)).toEqual(['sun-early', 'sun-late', 'sun-tba']);
  });

  it('excludes whichever day is selected', () => {
    const groups = searchOtherDays(sets, 'kaskade', 2, stages);
    expect(groups.map((g) => g.dayIndex)).toEqual([0, 1]);
  });

  it('returns no groups for a blank query or no match', () => {
    expect(searchOtherDays(sets, '  ', 0, stages)).toEqual([]);
    expect(searchOtherDays(sets, 'nobody', 0, stages)).toEqual([]);
  });

  it('skips sets without a dayIndex', () => {
    const groups = searchOtherDays([mk('x', { artist: 'Kaskade', dayIndex: undefined })], 'kaskade', 0, stages);
    expect(groups).toEqual([]);
  });
});
