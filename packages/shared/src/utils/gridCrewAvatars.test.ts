import { describe, it, expect } from 'vitest';
import { buildGridCrewAvatars, buildGridCrewAvatarsBySet, crewPickLine, type GridCrewProfile } from './gridCrewAvatars';

const profiles: GridCrewProfile[] = [
  { id: 'p1', userId: 'u1', name: 'Zed', avatarUrl: 'https://x/z.png' },
  { id: 'p2', userId: 'u2', name: 'Amy' },
  { id: 'p3', userId: 'u3', name: 'Bo' },
  { id: 'p4', userId: 'u4', name: 'Cy' },
  { id: 'p1b', userId: 'u1', name: 'Zed' },
];
const byId = new Map(profiles.map((p) => [p.id, p]));

describe('buildGridCrewAvatars', () => {
  it('returns null when nobody picked the set', () => {
    expect(buildGridCrewAvatars([], byId)).toBeNull();
  });

  it('orders by priority then name and caps at 3 with an overflow count', () => {
    const r = buildGridCrewAvatars(
      [
        { profileId: 'p1', priority: 'maybe' },
        { profileId: 'p2', priority: 'want-to-see' },
        { profileId: 'p3', priority: 'must' },
        { profileId: 'p4', priority: 'must' },
      ],
      byId,
    )!;
    expect(r.shown.map((a) => a.name)).toEqual(['Bo', 'Cy', 'Amy']);
    expect(r.total).toBe(4);
    expect(r.overflow).toBe(1);
    expect(r.label).toBe('4 crew members picked this');
  });

  it('dedupes one avatar per human and keeps their strongest pick', () => {
    const r = buildGridCrewAvatars(
      [
        { profileId: 'p1', priority: 'maybe' },
        { profileId: 'p1b', priority: 'must' },
      ],
      byId,
    )!;
    expect(r.total).toBe(1);
    expect(r.shown).toHaveLength(1);
    expect(r.shown[0]!.priority).toBe('must');
    expect(r.label).toBe('1 crew member picked this');
  });

  it('keeps unknown profiles as anonymous crew members', () => {
    const r = buildGridCrewAvatars([{ profileId: 'ghost', priority: 'must' }], byId)!;
    expect(r.shown[0]).toMatchObject({ key: 'ghost', name: 'Crew member' });
  });
});

describe('buildGridCrewAvatarsBySet', () => {
  const crewPicks: Record<string, { profileId: string; priority: 'must' }[]> = { a: [{ profileId: 'p2', priority: 'must' }] };
  const allPicks: Record<string, { profileId: string; priority: 'must' }[]> = {
    a: [{ profileId: 'p2', priority: 'must' }],
    b: [
      { profileId: 'p3', priority: 'must' },
      { profileId: 'p4', priority: 'must' },
    ],
  };
  const source = (hasActiveCrew: boolean) => ({
    hasActiveCrew,
    getCrewPicks: (id: string) => crewPicks[id] ?? [],
    getOtherPicks: (id: string) => allPicks[id] ?? [],
  });

  it('with an active crew, uses only the crew-scoped picks and draws avatars', () => {
    const m = buildGridCrewAvatarsBySet(['a', 'b'], source(true), profiles);
    expect([...m.keys()]).toEqual(['a']);
    expect(m.get('a')!.shown[0]!.name).toBe('Amy');
  });

  it('with no active crew, keeps the plain getOtherPicks count and draws no avatars', () => {
    const m = buildGridCrewAvatarsBySet(['a', 'b', 'c'], source(false), profiles);
    expect([...m.keys()]).toEqual(['a', 'b']);
    expect(m.get('b')).toMatchObject({ total: 2, shown: [], overflow: 0, label: '2 others picked this' });
  });
});

describe('crewPickLine', () => {
  const pick = (profileId: string, priority: 'must' | 'maybe' = 'must') => ({ profileId, priority });
  const line = (picks: ReturnType<typeof pick>[], map = byId) => crewPickLine(buildGridCrewAvatars(picks, map));

  it('is null for no avatars and for the no-crew count entry', () => {
    expect(crewPickLine(null)).toBeNull();
    expect(crewPickLine({ total: 2, shown: [], overflow: 0, label: '2 others picked this' })).toBeNull();
  });

  it('names one, two, or two plus a count', () => {
    expect(line([pick('p2')])).toBe('Amy picked this');
    expect(line([pick('p2'), pick('p3')])).toBe('Amy and Bo picked this');
    expect(line([pick('p2'), pick('p3'), pick('p4'), pick('p1')])).toBe('Amy, Bo and 2 more picked this');
  });

  it('never prints the fallback name, and counts instead', () => {
    expect(line([pick('ghost')])).toBe('1 of your crew picked this');
    expect(line([pick('ghost'), pick('p2')])).toBe('2 of your crew picked this');
  });
});
