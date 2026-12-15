import { describe, it, expect } from 'vitest';
import { CREW_POSTER_NO_SEEN, crewPosterContent, lovedByLabel } from './crewWrapPoster';
import type { CrewWrapData } from '../types/crewWrap';

const seen = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ setId: `s${i}`, artist: i === 1 ? null : `Artist ${i}`, count: 3 }));

const wrap = (over: Partial<CrewWrapData> = {}): CrewWrapData => ({
  crewId: 'c',
  festivalId: 'f',
  memberCount: 4,
  members: [],
  topOverlap: null,
  overlapMatrix: [],
  setsSeenTogether: seen(8),
  totalSplit: 123.45,
  biggestSpender: { userId: 'u', name: 'Sam', amount: 99.5 },
  perMember: [],
  currency: 'EUR',
  ...over,
});

describe('crewPosterContent', () => {
  it('shows money in the wrap currency when on', () => {
    const c = crewPosterContent(wrap(), { showMoney: true });
    expect(c.spotlight).toEqual({ label: 'Biggest spender', value: 'Sam', sub: 'fronted €99.50' });
    expect(c.stats.find((s) => s.label === 'Split')?.value).toBe('€123.45');
    expect(c.seenTogether).toHaveLength(3);
    expect(c.dominant).toEqual({ value: '8', label: 'sets loved together' });
    expect(crewPosterContent(wrap({ biggestSpender: null }), { showMoney: true }).spotlight).toBeNull();
  });

  it('shows no amount anywhere when money is off, and does not list the favorite twice', () => {
    const c = crewPosterContent(wrap(), { showMoney: false });
    const strings = JSON.stringify([c.spotlight, c.stats, c.seenTogether.map((s) => s.artist)]);
    expect(strings).not.toMatch(/[$€£]|\d\.\d/);
    expect(c.spotlight).toEqual({ label: 'Crew top set', value: 'Artist 0', sub: '3 of you rated it highly' });
    expect(c.stats.map((s) => s.label)).toEqual(['Crew', 'Seen together']);
    expect(c.seenTogether.map((s) => s.setId)).toEqual(['s1', 's2', 's3']);
  });

  it('handles an unnamed favorite and no seen-together sets', () => {
    const unnamed = wrap({ setsSeenTogether: [{ setId: 'x', artist: null, count: 2 }] });
    expect(crewPosterContent(unnamed, { showMoney: false }).spotlight?.value).toBe('A set you all loved');
    expect(crewPosterContent(wrap({ setsSeenTogether: [] }), { showMoney: false }).spotlight).toBeNull();
  });

  it('words the top-rated count once, in US spelling', () => {
    expect(lovedByLabel(3)).toBe('3 of you rated it highly');
    expect(lovedByLabel(1)).toBe('One of you rated it highly');
    const c = crewPosterContent(wrap(), { showMoney: false });
    expect(JSON.stringify(c)).not.toMatch(/favourite/i);
  });

  it('names a set with no artist instead of printing its id', () => {
    const c = crewPosterContent(wrap(), { showMoney: true });
    expect(c.seenTogether.map((r) => r.artist)).toEqual(['Artist 0', 'Unknown artist', 'Artist 2']);
    expect(JSON.stringify(c.seenTogether)).not.toContain('"artist":null');
  });

  it('words the empty seen-together line without an em dash', () => {
    expect(CREW_POSTER_NO_SEEN).not.toContain('\u2014');
  });
});
