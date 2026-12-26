import { describe, expect, it } from 'vitest';
import type { CrewWrapData } from '../types/crewWrap';
import type { WrapCard } from '../types/wrap';
import { contrastRatio } from './lockscreenModel';
import { POSTER_FACES, widthOf } from './posterType';
import type { PosterModel } from './dayPoster';
import { crewWrapPoster, fitText, wrapCardPoster, type WrapPoster } from './sharePoster';
import { plannedSet, ratedSet, wrapResponse } from './sharePoster.fixture';
import { buildWrapCards } from './wrap';

/** Text boxes from the capitals to the baseline, or to the tail of a letter such as "g". */
const boxes = (m: PosterModel) =>
  m.texts.map((t) => {
    const w = widthOf(t.t, t.s, t.face);
    const left = t.align === 'right' ? t.x - w : t.x;
    return { t: t.t, left, right: left + w, top: t.base - POSTER_FACES[t.face].cap * t.s, bottom: t.base + (/[gjpqyQ,;()]|[^ -~]/.test(t.t) ? 0.2 : 0) * t.s };
  });

/** What a person would see as a fault: text off the page, too small, or two things on one place. */
function faults(m: WrapPoster): string[] {
  const out: string[] = [];
  const all = [
    ...boxes(m),
    ...m.ratings.map((r) => ({ t: 'sign', left: r.x, right: r.x + r.s, top: r.y, bottom: r.y + r.s })),
    ...m.icons.map((i) => ({ t: 'star', left: i.x, right: i.x + i.s, top: i.y, bottom: i.y + i.s })),
    { t: 'FESTIE', left: m.logo.x, right: m.logo.x + m.logo.width, top: m.logo.y, bottom: m.logo.y + m.logo.height },
  ];
  for (const b of all) if (b.left < 10 || b.right > 94.2 || b.top < 20 || b.bottom > 172) out.push(`off: ${b.t}`);
  for (const t of m.texts) if (t.s < 3.15 - 1e-9) out.push(`small: ${t.t} ${t.s}`);
  all.forEach((a, i) =>
    all.slice(i + 1).forEach((b) => {
      if (a.left < b.right - 0.1 && b.left < a.right - 0.1 && a.top < b.bottom - 0.1 && b.top < a.bottom - 0.1) out.push(`collide: ${a.t} / ${b.t}`);
    }),
  );
  return out;
}

const words = 'Skull Machine Black Tiger Sex b2b Kai Wachi vs. Alison Wonderland & The Heartfeldt Subtronics Ünïcödé 日本語 🔥 Pneumonoultramicroscopicsilicovolcanoconiosis x (Live) 3OH!3'.split(' ');
/** The same "random" names on every run. */
function name(seed: number, count: number): string {
  let n = seed * 7919 + 13;
  return Array.from({ length: count }, () => words[(n = (n * 1103515245 + 12345) & 0x7fffffff) % words.length]).join(' ');
}
const draw = (card: WrapCard, festivalName = 'Moonlit Orchard Fest 2027', handle: string | null = null) =>
  wrapCardPoster({ card, festivalName, handle, byline: `${handle ? `${handle} · ` : ''}Jan 23–24, 2027` });
const textsOf = (m: PosterModel) => m.texts.map((t) => t.t);

describe('share pictures with long names', () => {
  it.each([0, 50, 100, 150])('keeps every text on the card, readable and apart, for 50 long names from number %i on every card', (start) => {
    for (let i = start; i < start + 50; i++) {
      const long = (k: number) => name(i * 10 + k, 1 + ((i + k) % 9));
      const days = Array.from({ length: 1 + (i % 6) }, (_, d) => ({ date: `2027-01-0${d + 1}`, label: d === 0 ? long(9) : null }));
      const planned = Array.from({ length: 9 }, (_, k) =>
        // The first two always clash.
        plannedSet(long(k), k < 2 ? 0 : k % days.length,`${12 + k}:00`, `${13 + k}:30`, { priority: 'must', crewAlso: 127, stageName: long(k + 1) }),
      );
      const rated = planned.slice(0, 3).map((s, k) => ratedSet(s.artist!, i % 2 ? 5 : 5 - k, { stageName: s.stageName, note: name(i, 1 + i) }));
      const crew = { id: 'c', name: long(5), memberCount: 128, photoAlbumUrl: null };
      const festival = { id: 'f', name: long(6), timeZone: null, days };
      const cards = buildWrapCards(wrapResponse({ festival, planned, topSets: rated, allRatings: rated, crew }));
      expect(cards.map((c) => c.kind)).toEqual(['plan', 'top', 'clash', 'crew', 'memory', 'summary']);
      for (const card of cards) expect(faults(draw(card, festival.name, i % 3 ? null : `@${'w'.repeat(1 + (i % 40))}`)), `${i} ${card.kind}`).toEqual([]);
      const wrap: CrewWrapData = {
        crewId: 'c', festivalId: 'f', memberCount: 128, members: [], topOverlap: null, overlapMatrix: [], perMember: [],
        setsSeenTogether: planned.map((s) => ({ setId: s.setId, artist: s.artist, count: 100 })), totalSplit: 1234567.89, biggestSpender: { userId: 'u', name: long(7), amount: 1 },
      };
      expect(faults(crewWrapPoster({ crewName: crew.name, festivalName: festival.name, wrap, showMoney: true, byline: 'Jan 23–24, 2027' })), `${i} crew wrap`).toEqual([]);
    }
  });

  it('makes a name smaller, then breaks it, and cuts it only at the end', () => {
    const fit = (t: string) => fitText(t, 'title', 58, 5.6, 4, 2);
    expect(fit('Nala')).toEqual({ s: 5.6, lines: ['Nala'] });
    expect(fit('Alison Wonderland Live').lines).toHaveLength(1);
    expect(fit('Alison Wonderland Live').s).toBeLessThan(5.6);
    expect(fit('Dillon Francis b2b Alison Wonderland').lines).toEqual(['Dillon Francis', 'b2b Alison Wonderland']);
    const cut = fit('Alison Wonderland b2b Dillon Francis b2b Subtronics b2b Kai Wachi');
    expect(cut.lines).toHaveLength(2);
    expect(cut.lines[1]).toMatch(/…$/);
  });

  it('cuts a 40-letter handle and a long spender, never the words after them or the dates', () => {
    const card = buildWrapCards(wrapResponse({ planned: [plannedSet('Nala', 0, '20:00', '21:00')] }))[0]!;
    const texts = textsOf(draw(card, 'The Annual Moonlit Orchard Music & Arts Festival of Central Florida', `@${'w'.repeat(40)}`));
    expect(texts[0]).toMatch(/^@w+…’s festival$/);
    expect(texts).toContain('Jan 23–24, 2027');
  });
});

describe('the cards of the Festival Wrap', () => {
  const must = { priority: 'must' } as const;
  const two = [plannedSet('Nala', 0, '14:15', '15:15', must), plannedSet('Wooli', 0, '15:00', '16:00'), plannedSet('Mau P', 1, '20:00', '21:00', must)];

  it('says whose festival it is: yours, "@name" when shown, or the crew', () => {
    const cards = buildWrapCards(wrapResponse({ planned: two.map((s) => ({ ...s, crewAlso: 1 })), crew: { id: 'c', name: 'Night Owls', memberCount: 4, photoAlbumUrl: null } }));
    const owners = (handle: string | null) => ['plan', 'crew'].map((k) => textsOf(draw(cards.find((c) => c.kind === k)!, undefined, handle))[0]);
    expect(owners(null)).toEqual(['My festival', 'Night Owls']);
    expect(owners('@riley')).toEqual(['@riley’s festival', '@riley · Night Owls']);
  });

  it('leads with the count, and draws one strip for the head, each fold and the foot', () => {
    const m = draw(buildWrapCards(wrapResponse({ planned: two }))[0]!);
    expect(textsOf(m)).toEqual([
      'My festival', 'Moonlit Orchard Fest 2027 · Jan 23–24, 2027', '3', 'sets planned',
      'Saturday', '2 sets', 'Nala', '2:15 PM · Neon Garden', 'Sunday', '1 set', 'Mau P', '8:00 PM · Neon Garden',
      'Make yours at', 'festie.us',
    ]);
    // Head, two folds, pole and foot.
    expect(m.paths).toHaveLength(5);
    expect(m.icons).toHaveLength(2);
    expect(Math.max(...m.texts.map((t) => t.s))).toBe(m.texts[2]!.s);
  });

  it('leads with the artist or the note, and shows the sign with the word of a rating', () => {
    const top = [ratedSet('Nala', 5, { note: 'Best   night\never' }), ratedSet('HoneyLuv', 4)];
    const cards = buildWrapCards(wrapResponse({ topSets: top, allRatings: top }));
    const best = draw(cards.find((c) => c.kind === 'top')!);
    expect(textsOf(best).slice(2, 4)).toEqual(['Nala', 'My top set, rated Fire']);
    expect(best.ratings.map((r) => r.rating)).toEqual([4]);
    expect(textsOf(best)).toContain('Good');
    const memory = draw(cards.find((c) => c.kind === 'memory')!);
    expect(textsOf(memory).slice(2, -2)).toEqual(['“Best night', 'ever”', 'Nala', 'Neon Garden · Sat']);
    expect(memory.paths).toHaveLength(3);
  });

  it('leaves out a zero, the big number again, and the days that stand below', () => {
    const summary = (planned = two) => textsOf(draw(buildWrapCards(wrapResponse({ planned })).find((c) => c.kind === 'summary')!));
    expect(summary()).toContain('3 planned · 1 stage');
    expect(summary([plannedSet('Nala', 0, null, null)])).toContain('1 stage · 1 day');
  });

  it('reads on every strip, for every festival colour', () => {
    const card = buildWrapCards(wrapResponse({ planned: two }))[0]!;
    for (let i = 0; i < 400; i++) {
      const m = draw(card, `fest-${i}`);
      const [head, first, second] = m.paths.map((p) => p.fill) as [string, string, string];
      expect(contrastRatio(m.texts[0]!.fill, head)).toBeGreaterThanOrEqual(4.4);
      // Four texts and a star stand on each day: its name, its count, the artist and the line under it.
      const at = (day: string) => m.texts.findIndex((t) => t.t === day);
      [first, second].forEach((fold, k) => {
        const inks = [...m.texts.slice(at(['Saturday', 'Sunday'][k]!)).slice(0, 4).map((t) => t.fill), m.icons[k]!.color];
        expect(inks).toHaveLength(5);
        for (const ink of inks) expect(contrastRatio(ink, fold)).toBeGreaterThanOrEqual(4.5);
      });
    }
  });

  it('draws the cloth through windows that Android can hold, from the top to the bottom', () => {
    const { windows } = draw(buildWrapCards(wrapResponse({ planned: two }))[0]!);
    expect(windows.every((w, i) => w.h <= 52.5 && w.y === (i ? windows[i - 1]!.y + windows[i - 1]!.h : 0))).toBe(true);
    expect(windows.at(-1)!.y + windows.at(-1)!.h).toBeCloseTo((1920 / 1080) * 100, 9);
  });
});
