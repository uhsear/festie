import { describe, it, expect } from 'vitest';
import {
  bothLovedLabel,
  crewPosterContent,
  crewWrapCaption,
  crewWrapView,
  lovedByLabel,
  lovedShareLabel,
  lovedTogetherLabel,
  othersWithoutTopSetsLabel,
  overlapText,
  posterTextSize,
} from './crewWrapPoster';
import { POSTER } from '../tokens/poster';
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
    expect(c.spotlight).toEqual({ label: 'Biggest spender', value: 'Sam', sub: 'paid €99.50' });
    expect(c.stats).toEqual([{ label: 'Split', value: '€123.45' }]);
    expect(c.seenTogether).toHaveLength(3);
    expect(c.dominant).toEqual({ value: '8', label: 'sets loved together' });
    expect(crewPosterContent(wrap({ biggestSpender: null }), { showMoney: true }).spotlight).toBeNull();
  });

  it('shows no amount anywhere when money is off, and does not list the favorite twice', () => {
    const c = crewPosterContent(wrap(), { showMoney: false });
    const strings = JSON.stringify([c.spotlight, c.stats, c.seenTogether.map((s) => s.artist)]);
    expect(strings).not.toMatch(/[$€£]|\d\.\d/);
    expect(c.spotlight).toEqual({ label: 'Crew top set', value: 'Artist 0', sub: '3 of 4' });
    expect(c.stats.map((s) => s.label)).toEqual([]);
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
    expect(lovedShareLabel(5, 6)).toBe('5 of 6');
    const c = crewPosterContent(wrap(), { showMoney: false });
    expect(JSON.stringify(c)).not.toMatch(/favourite/i);
  });

  it('names a set with no artist instead of printing its id', () => {
    const c = crewPosterContent(wrap(), { showMoney: true });
    expect(c.seenTogether.map((r) => r.artist)).toEqual(['Artist 0', 'Unknown artist', 'Artist 2']);
    expect(JSON.stringify(c.seenTogether)).not.toContain('"artist":null');
  });

  it('words the shared counts and the caption, singular and plural', () => {
    expect([lovedTogetherLabel(1), lovedTogetherLabel(3)]).toEqual(['set loved together', 'sets loved together']);
    expect([bothLovedLabel(1), bothLovedLabel(3)]).toEqual(['1 set you both loved', '3 sets you both loved']);
    expect(crewWrapCaption('Fest', wrap())).toBe('Fest \u00b7 4 members \u00b7 €123.45 split');
    expect(crewWrapCaption('Fest', wrap({ memberCount: 1, totalSplit: 0 }))).toBe('Fest \u00b7 1 member');
  });

  it('counts the members without a card, and says nothing at none', () => {
    expect(othersWithoutTopSetsLabel(0)).toBeNull();
    expect(othersWithoutTopSetsLabel(1)).toBe('1 other has no set rated Good or Fire');
    expect(othersWithoutTopSetsLabel(9)).toBe('9 others have no set rated Good or Fire');
  });
});

describe('Wrap poster fit', () => {
  it('ends the fullest crew poster above the footer, with money off and on', () => {
    const { layout, font, line, detailLine, height } = POSTER;
    const row = Math.max(layout.crewRowMin, 2 * layout.crewRowPad + 2 * font.longCrewName * line);
    const pair = layout.sectionGap + detailLine + font.pair * line;
    const money = layout.sectionGap + font.stat * line + detailLine;
    const rows = (showMoney: boolean) => crewPosterContent(wrap(), { showMoney }).seenTogether.length * row;
    const start = layout.bodyTop + detailLine;
    const footerTop = height - layout.footerBottom - layout.footerHeight;
    expect(start + detailLine + row + rows(false) + pair).toBeLessThan(footerTop);
    expect(start + rows(true) + pair + money).toBeLessThan(footerTop);
  });

  it('draws a short name large and a long one small', () => {
    const { layout, font } = POSTER;
    const size = (name: string) => posterTextSize(name, layout.nameWidth, font.name, font.longName);
    expect(size('Kaskade')).toBe(font.name);
    expect(size('Skull Machine (Black Tiger Sex Machine x Kai Wachi)')).toBe(font.longName);
    expect(size('SKULL MACHINE X KAI WACHI')).toBe(font.longName);
  });
});

describe('crewWrapView', () => {
  const none = { setsSeenTogether: [], totalSplit: 0, biggestSpender: null };
  const flags = (over: Partial<CrewWrapData>, awardRows: unknown[] = []) => {
    const { hasData, canShare, hasMoney } = crewWrapView(wrap({ ...none, ...over }), awardRows);
    return { hasData, canShare, hasMoney };
  };
  const pair = { aUserId: 'a', aName: 'Ana', bUserId: 'b', bName: 'Ben', shared: 1, sharedSets: [] };

  it.each([
    ['nothing', {}, [], { hasData: false, canShare: false, hasMoney: false }],
    ['a split only', { totalSplit: 12 }, [], { hasData: true, canShare: false, hasMoney: true }],
    ['a biggest spender only', { biggestSpender: { userId: 'u', name: 'Sam', amount: 5 } }, [], { hasData: true, canShare: false, hasMoney: true }],
    ['awards only', {}, [{}], { hasData: true, canShare: false, hasMoney: false }],
    ['a taste pair only', { topOverlap: pair }, [], { hasData: true, canShare: false, hasMoney: false }],
    ['one loved set', { setsSeenTogether: seen(1) }, [], { hasData: true, canShare: true, hasMoney: false }],
    ['a loved set but no members', { setsSeenTogether: seen(1), memberCount: 0 }, [], { hasData: false, canShare: false, hasMoney: false }],
  ])('with %s', (_name, over, awardRows, expected) => {
    expect(flags(over, awardRows)).toEqual(expected);
  });

  it('gives a card only to members with a top set, and counts the rest', () => {
    const amy = { userId: 'a', name: 'Amy', topSets: [{ setId: 's1', artist: 'HAYLA', rating: 5 }] };
    const bo = { userId: 'b', name: 'Bo', topSets: [] };
    expect(crewWrapView(wrap({ perMember: [bo, amy] }), [])).toMatchObject({ ranked: [amy], others: '1 other has no set rated Good or Fire' });
    expect(crewWrapView(wrap({ perMember: [amy] }), []).others).toBeNull();
  });
});

describe('overlapText', () => {
  const pair = (shared: number, sharedSets: string[]) =>
    overlapText({ aUserId: 'a', aName: 'Ana', bUserId: 'b', bName: 'Ben', shared, sharedSets });

  it('names the pair and words one or several shared sets', () => {
    expect(pair(1, ['Aphex'])).toEqual({ value: 'Ana + Ben', sub: '1 set you both loved · Aphex' });
    expect(pair(2, ['Aphex', 'Bonobo']).sub).toBe('2 sets you both loved · Aphex, Bonobo');
  });

  it('ends at the count when no set is named, and names three at most', () => {
    expect(pair(2, []).sub).toBe('2 sets you both loved');
    expect(pair(7, ['A', 'B', 'C', 'D', 'E']).sub).toBe('7 sets you both loved · A, B, C');
  });
});
