import { describe, expect, it } from 'vitest';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { EDC_SETS, EDC_STAGES } from './lockscreen.fixture';
import { LOCKSCREEN_PRESETS, POSTER_TOP_U, type LockscreenInput } from './lockscreen';
import { artistDisplayName, formatTimeCompact } from './format';
import { posterBand } from './festivalTint';
import { PRIORITY_SYMBOLS } from '../constants/config';
import { clockHead } from '../brand/clothStrips';
import { colourUnder, posterFaults } from './posterChecks.fixture';
import { widthOf } from './posterType';
import {
  balancedRanges,
  buildLockscreenPictures,
  contrastRatio,
  fitBlockText,
  gridPages,
  inkOn,
  lockscreenSizeFromScreen,
  setsSpanLabel,
  stageMark,
  stageText,
  wordWidthU,
  wrapArtist,
} from './lockscreenModel';
import { defaultScheduleImageDay } from './scheduleImage';
import { getSetTimeBounds } from './setStatus';

const stages: Stage[] = EDC_STAGES.map(([id, name, color]) => ({
  id, name, color, festivalId: 'f', createdAt: '', updatedAt: '',
}));
const sets: FestivalSet[] = EDC_SETS.map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
}));
const days: FestivalDay[] = ['Friday', 'Saturday', 'Sunday'].map((label, i) => ({
  id: `d${i}`, festivalId: 'f', date: `2026-11-0${6 + i}`, label, dayIndex: i, createdAt: '', updatedAt: '',
}));
const friday = sets.filter((s) => s.dayIndex === 0);
const cycle: Priority[] = ['must', 'want-to-see', 'maybe'];
const pick = (list: FestivalSet[], n: number): Record<string, Priority> =>
  Object.fromEntries(list.slice(0, n).map((s, i) => [s.id, cycle[i % 3]!]));
const spread = (n: number): Record<string, Priority> =>
  Object.fromEntries(
    friday.filter((_, i) => i % Math.floor(44 / n) === 0).slice(0, n).map((s, i) => [s.id, cycle[i % 3]!]),
  );

const base: LockscreenInput = {
  festival: { name: 'EDC Orlando 2026', b2bSeparator: 'B2B' },
  sets, stages, days, picks: {}, dayIndex: 0, mode: 'picks', theme: 'dark',
  width: 1179, height: 2556, savedAt: new Date(2026, 10, 3, 14, 41),
};
type Model = ReturnType<typeof buildLockscreenPictures>;
const build = (over: Partial<LockscreenInput>) => buildLockscreenPictures({ ...base, ...over });
const ids = (m: Model) => m.pages.flatMap((p) => p.setIds);
const grid = (m: Model, i = 0) => m.pages[i]!.grid!;
const texts = (m: Model, i = 0) => m.pages[i]!.poster.texts;
const linesOf = (m: Model, i = 0) => texts(m, i).map((t) => t.t);
const said = (m: Model) => m.pages.map((_, i) => linesOf(m, i).join(' ')).join(' ');
/** The lines of artist names: no other text of a picks picture has one of these three faces. */
const names = (m: Model, i = 0) => texts(m, i).filter((t) => ['must', 'want', 'maybe'].includes(t.face));
const times = (m: Model, i = 0) => texts(m, i).filter((t) => t.face === 'time');
const heightU = (m: Model) => (m.height / m.width) * 100;
/** The grid ends above the torch and camera buttons. */
const contentEndU = (m: Model) => 0.885 * heightU(m);
/** Lowest baseline of the rows: what stands under it is the Festie name and the line that says when it was saved. */
const rowsEnd = (m: Model, i = 0) => Math.max(...texts(m, i).filter((t) => !t.t.startsWith('Saved')).map((t) => t.base));

describe('helpers', () => {
  it('balances 14 as 7+7, never 12+2', () => {
    expect(balancedRanges(14, 2)).toEqual([[0, 7], [7, 14]]);
    expect(balancedRanges(5, 2)).toEqual([[0, 3], [3, 5]]);
  });
  it('a word wider than the line breaks with a hyphen, and the joined lines rebuild the word', () => {
    expect(wrapArtist('Fury with MC Dino', 6.4, 55)).toEqual(['Fury with MC', 'Dino']);
    const word = 'Supercalifragilisticexpialidocious';
    const lines = wrapArtist(word, 4, 20);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines.slice(0, -1)) expect(l.endsWith('-')).toBe(true);
    for (const l of lines) expect(l).not.toContain('…');
    expect(lines.map((l) => l.replace(/-$/, '')).join('')).toBe(word);
    for (const l of lines) expect(l.replace(/-$/, '').length).toBeGreaterThanOrEqual(2);
  });
  it('wrapArtist breaks after an existing slash without adding a hyphen', () => {
    expect(wrapArtist('Alpha/Bravo', 4, 18)).toEqual(['Alpha/', 'Bravo']);
  });
  it('fitBlockText steps the size down, and returns null when no size fits', () => {
    const fit = fitBlockText('Interplanetary Criminal', 4, 2.2, 14.2, 20)!;
    expect(fit.sizeU).toBeLessThan(4);
    expect(fit.lines.length * fit.sizeU * 1.12 + 1.2).toBeLessThanOrEqual(20);
    expect(fitBlockText('Interplanetary Criminal', 4, 2.2, 14.2, 3)).toBeNull();
  });
  it('gridPages cuts on whole hours with one hour height', () => {
    const { pages, hourU } = gridPages(780, 1440, [800, 900, 1000, 1300], 5, 72, false);
    expect(pages.length).toBe(2);
    expect(pages[0]!.endMinute).toBe(pages[1]!.startMinute);
    for (const p of pages) expect(p.startMinute % 60).toBe(0);
    expect(hourU).toBeGreaterThanOrEqual(11.5);
  });
  it('uses the phone screen size and falls back to a default size', () => {
    expect(lockscreenSizeFromScreen(393, 852, 3)).toEqual({ width: 1179, height: 2556 });
    expect(lockscreenSizeFromScreen(1024, 768, 2)).toEqual({ width: 1290, height: 2796 });
  });
  it('spans an image from its first start to its latest end', () => {
    const at = (startTime: string, endTime: string) => ({ ...friday[0]!, startTime, endTime });
    expect(setsSpanLabel([at('13:00', '22:00'), at('14:00', '15:00')])).toBe(`${formatTimeCompact('13:00')} – ${formatTimeCompact('22:00')}`);
    expect(setsSpanLabel([])).toBe('');
  });
});

describe('contrast', () => {
  it('holds 4.5 / 3 / 4.5 for every EDC stage in both themes', () => {
    for (const [, , color] of EDC_STAGES) {
      for (const theme of ['dark', 'light'] as const) {
        const bg = theme === 'dark' ? '#0a0a0a' : '#ffffff';
        expect(contrastRatio(stageText(color, theme), bg)).toBeGreaterThanOrEqual(4.5);
        const mark = stageMark(color, theme);
        expect(contrastRatio(mark, bg)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(inkOn(mark), mark)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('list modes', () => {
  it('normalizes decomposed artist names to NFC so the width table counts one glyph', () => {
    const nfd = sets.map((s) => (s.id === 'edco26-d0-me-n-u' ? { ...s, artist: 'Menü' } : s));
    const m = build({ sets: nfd, picks: { 'edco26-d0-me-n-u': 'must' } });
    expect(names(m).map((t) => t.t)).toEqual(['Menü']);
  });
  it('3 picks: large type, one page, nothing lost', () => {
    const picks = pick(friday, 3);
    const m = build({ picks });
    expect(m.pages).toHaveLength(1);
    // The old large tiers drew names at 6.4u and 7.6u.
    for (const t of names(m)) expect(t.s).toBeGreaterThanOrEqual(6.4);
    expect(ids(m).sort()).toEqual(Object.keys(picks).sort());
    expect(said(m)).not.toMatch(/\d of \d/);
    expect(linesOf(m)[0]).toBe('Friday');
  });
  it('9 picks: one page, with every row between the head and the Festie name', () => {
    const m = build({ picks: spread(9) });
    expect(m.pages).toHaveLength(1);
    expect(ids(m)).toHaveLength(9);
    for (const t of names(m)) expect(t.s).toBeGreaterThanOrEqual(4.6);
    expect(rowsEnd(m)).toBeLessThanOrEqual(0.884 * heightU(m));
    const head = Math.max(...texts(m).filter((t) => t.t === 'Friday' || t.t.startsWith('EDC')).map((t) => t.base));
    for (const t of times(m)) expect(t.base - t.s).toBeGreaterThan(head);
  });
  it('14 picks take two balanced images, each with its stage names, its ratings and a 4.2u artist floor', () => {
    const picks = pick(friday, 14);
    const m = build({ picks });
    expect(m.pages.map((p) => p.setIds.length)).toEqual([7, 7]);
    expect(ids(m).sort()).toEqual(Object.keys(picks).sort());
    m.pages.forEach((p, i) => {
      for (const t of names(m, i)) expect(t.s).toBeGreaterThanOrEqual(4.2);
      expect(p.poster.icons.filter((icon) => icon.icon !== 'clash')).toHaveLength(7);
      const drawn = linesOf(m, i).join(' ');
      for (const id of p.setIds) expect(drawn).toContain(stages.find((s) => s.id === sets.find((x) => x.id === id)!.stageId)!.name);
      expect(rowsEnd(m, i)).toBeLessThanOrEqual(0.884 * heightU(m));
    });
  });
  it('30 picks: balanced images that say which one they are, in time order, with every row above the buttons', () => {
    const picks = spread(30);
    const m = build({ picks });
    expect(m.pages.map((p) => p.setIds.length)).toEqual([10, 10, 10]);
    expect(ids(m).sort()).toEqual(Object.keys(picks).sort());
    const starts = ids(m).map((id) => getSetTimeBounds(sets.find((s) => s.id === id)!, days)!.startMs);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    m.pages.forEach((_, i) => {
      expect(linesOf(m, i).join(' ')).toContain(`${i + 1} of 3`);
      // Every time ends above the torch and camera buttons.
      for (const t of times(m, i)) expect(t.base).toBeLessThanOrEqual(0.875 * heightU(m));
      expect(rowsEnd(m, i)).toBeLessThanOrEqual(0.884 * heightU(m));
    });
  });
  it('fewer images beat bigger text: a day splits only when its rows do not fit at the smallest size', () => {
    for (const n of [1, 3, 5, 9]) expect(build({ picks: spread(n) }).pages, `${n} picks`).toHaveLength(1);
    // Nine names stand smaller than three, and still on one image.
    const largest = (n: number) => Math.max(...names(build({ picks: spread(n) })).map((t) => t.s));
    expect(largest(9)).toBeLessThan(largest(3));
  });
  it('priority filter keeps only the chosen priorities', () => {
    const m = build({ picks: pick(friday, 9), priorities: ['must'] });
    expect(ids(m)).toHaveLength(3);
    expect(m.pages[0]!.poster.icons.filter((i) => i.icon !== 'clash').map((i) => i.icon)).toEqual(['must', 'must', 'must']);
    expect(said(m)).toContain('Must-sees');
  });
  it('the big clock moves the head down and never loses a set', () => {
    const picks = spread(9);
    const normal = build({ picks });
    const tall = build({ picks, tallClock: true });
    expect(texts(tall)[0]!.base).toBeGreaterThan(texts(normal)[0]!.base);
    expect(tall.pages.length).toBeGreaterThanOrEqual(normal.pages.length);
    expect(ids(tall)).toHaveLength(9);
  });
  it('a past-midnight set sorts after 23:00, under its own title with the next date', () => {
    const late: FestivalSet[] = [
      { ...friday[0]!, id: 'late', artist: 'Late One', startTime: '00:30', endTime: '02:00' },
      { ...friday[1]!, id: 'eve', artist: 'Evening', startTime: '23:00', endTime: '23:50' },
      { ...friday[2]!, id: 'aft', artist: 'Afternoon', startTime: '15:00', endTime: '16:00' },
    ];
    const m = build({ sets: late, picks: { late: 'must', eve: 'want-to-see', aft: 'maybe' } });
    expect(ids(m)).toEqual(['aft', 'eve', 'late']);
    const yOf = (t: string) => texts(m).find((x) => x.t === t)!.base;
    expect(yOf('After midnight · Sat, Nov 7')).toBeGreaterThan(yOf('Evening'));
    expect(yOf('After midnight · Sat, Nov 7')).toBeLessThan(yOf('Late One'));
  });
  it('flags clashes only between the user own picks', () => {
    const a: FestivalSet = { ...friday[0]!, id: 'a', artist: 'Aaa', startTime: '20:00', endTime: '21:00', stageId: 'bacardi' };
    const b: FestivalSet = { ...friday[1]!, id: 'b', artist: 'Bbb', startTime: '20:30', endTime: '21:30', stageId: 'neon-garden' };
    const c: FestivalSet = { ...friday[2]!, id: 'c', artist: 'Ccc', startTime: '20:00', endTime: '21:00', stageId: 'neon-garden' };
    const both = build({ sets: [a, b, c], picks: { a: 'must', b: 'must' } });
    expect(linesOf(both)).toContain('30 min clash');
    expect(ids(both)).toEqual(['a', 'b']);
    const other = build({ sets: [a, b, c], picks: { a: 'must', c: 'maybe' } });
    expect(linesOf(other)).toContain('1 h clash');
    const unpicked = build({ sets: [a, b, c], picks: { a: 'must' } });
    expect(said(unpicked)).not.toMatch(/clash/i);
    expect(unpicked.pages[0]!.poster).toMatchObject({ bars: [], setIds: ['a'] });
  });
  it('crew mode attaches initials, skips the user, and marks solo sets', () => {
    const picks = pick(friday, 2);
    const [s0, s1] = Object.keys(picks) as [string, string];
    const member = (userId: string, name: string) => ({ userId, name });
    const m = build({
      mode: 'crew',
      picks,
      selfUserId: 'me',
      crewLoaded: true,
      crewOverlap: {
        [s0]: {
          setId: s0,
          memberCount: 5,
          members: [member('me', 'Me Self'), member('a', 'Jordan Lee'), member('b', 'Mika'), member('c', 'Priya Rao'), member('d', 'Dee Dee'), member('e', 'Eli')],
        },
      },
    });
    // One line per set, in the order of the sets.
    expect([...ids(m)].sort()).toEqual([s0, s1].sort());
    const crew = texts(m).filter((t) => /with |just you/.test(t.t)).sort((a, b) => a.base - b.base);
    expect(crew).toHaveLength(2);
    expect(crew[ids(m).indexOf(s0)]!.t).toContain('with JL, MI, PR +2');
    expect(crew[ids(m).indexOf(s1)]!.t).toContain('just you');
    expect(said(m)).toContain('Picks + crew');
  });
  it('crew mode never says "just you" before the overlap has loaded', () => {
    const m = build({ mode: 'crew', picks: pick(friday, 2), crewOverlap: {} });
    expect(ids(m)).toHaveLength(2);
    expect(said(m)).not.toMatch(/just you|with /);
  });
  it('counts picks with no set time, and only those that pass the filter', () => {
    const tba: FestivalSet = { ...friday[0]!, id: 'tba', startTime: '', endTime: '' };
    const m = build({ sets: [...sets, tba], picks: { ...pick(friday, 2), tba: 'must' } });
    expect(linesOf(m)).toContain('+1 pick has no set time yet');
    const filtered = build({ sets: [...sets, tba], picks: { ...pick(friday, 2), tba: 'maybe' }, priorities: ['must'] });
    expect(said(filtered)).not.toContain('no set time');
  });
  it('all days builds one series per day with a day-specific header', () => {
    const picks = { ...pick(friday, 2), ...pick(sets.filter((s) => s.dayIndex === 2), 1) };
    const m = build({ picks, dayIndex: 'all' });
    expect(m.pages.map((p) => p.dayIndex)).toEqual([0, 2]);
    expect(m.pages.map((_, i) => linesOf(m, i)[0])).toEqual(['Friday', 'Sunday']);
    expect(m.pages.map((_, i) => linesOf(m, i).find((t) => t.startsWith('EDC')))).toEqual(['EDC Orlando 2026 · Nov 6', 'EDC Orlando 2026 · Nov 8']);
  });
  it('an empty result has no pages', () => {
    const m = build({ picks: {} });
    expect(m.empty).toBe(true);
    expect(m.pages).toEqual([]);
  });
});

describe('theme and zones', () => {
  it('dark stands on the dark ground, sunlight has a dark top and a white sheet from the wave under the head', () => {
    const dark = build({ picks: pick(friday, 3) }).pages[0]!.poster;
    expect(dark).toMatchObject({ ground: '#0a0a0a', sheet: null, logo: { ink: 'stage' } });
    expect(dark.paths[0]!.fill).toBe(clockHead(posterBand('EDC Orlando 2026').hue));
    const light = build({ picks: pick(friday, 3), theme: 'light' }).pages[0]!.poster;
    expect(light).toMatchObject({ ground: '#0a0a0a', sheet: { color: '#ffffff' }, logo: { ink: 'daylight' } });
    const [head, time] = [light.texts.find((t) => t.t.startsWith('EDC'))!, light.texts.find((t) => t.face === 'time')!];
    expect(light.sheet!.y).toBeGreaterThan(head.base);
    expect(light.sheet!.y).toBeLessThan(time.base);
  });
  it('content sits in 0.38 to 0.884 of the height, 0.45 with the big clock', () => {
    const top = (m: Model) => (texts(m)[0]!.base - 0.68 * texts(m)[0]!.s) / heightU(m);
    for (const picks of [pick(friday, 3), spread(9), spread(30)]) {
      const [m, tall] = [build({ picks }), build({ picks, tallClock: true })];
      expect(top(m)).toBeCloseTo(0.38);
      expect(top(tall)).toBeCloseTo(0.45);
      for (const x of [m, tall]) x.pages.forEach((_, i) => expect(rowsEnd(x, i) / heightU(x)).toBeLessThanOrEqual(0.884));
    }
  });
  it('stamps the save time centred under the Festie name on every image, clear of the corner buttons', () => {
    const widest = new Date(2026, 10, 16, 12, 41);
    for (const m of [build({ picks: pick(friday, 3), savedAt: widest }), build({ picks: spread(30), savedAt: widest })]) {
      m.pages.forEach(({ poster: { logo } }, i) => {
        const saved = texts(m, i).filter((t) => t.t.startsWith('Saved'));
        expect(saved).toMatchObject([{ t: 'Saved Nov 16, 12:41 PM', x: 50, align: 'center' }]);
        const half = widthOf(saved[0]!.t, saved[0]!.s, saved[0]!.face) / 2;
        for (const [left, right] of [[50 - half, 50 + half], [logo.x, logo.x + logo.width]]) {
          expect(left).toBeGreaterThanOrEqual(26);
          expect(right).toBeLessThanOrEqual(74);
        }
        expect(saved[0]!.base - saved[0]!.s).toBeGreaterThanOrEqual(logo.y + logo.height - 0.5);
        expect(saved[0]!.base / heightU(m)).toBeLessThanOrEqual(0.96);
      });
    }
  });
  it('clock: widgets starts content at 0.50; tallClock stays an alias for big', () => {
    const top = (over: Partial<LockscreenInput>) => {
      const m = build({ picks: pick(friday, 3), ...over });
      return (texts(m)[0]!.base - 0.68 * texts(m)[0]!.s) / heightU(m);
    };
    expect(top({ clock: 'widgets' })).toBeCloseTo(0.5);
    expect(top({ clock: 'big' })).toBeCloseTo(top({ tallClock: true }));
    expect(top({ clock: 'normal', tallClock: true })).toBeCloseTo(0.38);
    expect(ids(build({ picks: pick(friday, 3), clock: 'widgets' }))).toHaveLength(3);
  });
  it('the head keeps a long day label, the festival and the date in full, inside the margins', () => {
    const opening = days.map((d, i) => (i === 0 ? { ...d, label: 'Day 1 - Opening Night' } : d));
    for (const picks of [pick(friday, 3), spread(30)]) {
      const m = build({ days: opening, picks });
      m.pages.forEach((p, i) => {
        const drawn = linesOf(m, i).join(' ');
        expect(drawn).toContain('Day 1 - Opening Night');
        expect(drawn).toContain('EDC Orlando 2026 · Nov 6');
        const day = texts(m, i).filter((t) => t.face === 'title');
        for (const t of day) {
          expect(t.s).toBeGreaterThanOrEqual(4.8);
          expect(t.x + widthOf(t.t, t.s, t.face)).toBeLessThanOrEqual(94.5 + 1e-6);
        }
        expect(posterFaults(p.poster, 3.15)).toEqual([]);
        if (m.pages.length > 1) expect(drawn).toContain(`${i + 1} of ${m.pages.length}`);
      });
    }
    const one = build({ picks: spread(9) });
    expect(texts(one)[0]).toMatchObject({ t: 'Friday', s: 8 });
    expect(linesOf(one)[1]).toBe('EDC Orlando 2026 · Nov 6');
  });
});

describe('grid modes', () => {
  it('short stage names skip a leading article on grid columns; a row of picks says the whole name', () => {
    const named = stages.map((s) => (s.id === friday[0]!.stageId ? { ...s, name: 'The Neon Garden Pavilion' } : s));
    const picks = pick(friday, 1);
    expect(linesOf(build({ stages: named, picks }))).toContain('The Neon Garden Pavilion');
    const columns = grid(build({ stages: named, picks, mode: 'full' })).columns;
    expect(columns.find((c) => c.stageId === friday[0]!.stageId)!.short).toBe('Neon');
  });
  it('the default gives one page per day, with every set once', () => {
    for (const dayIndex of [0, 1, 2]) {
      const m = build({ mode: 'full', picks: {}, dayIndex });
      expect(m.pages).toHaveLength(1);
      expect(ids(m).sort()).toEqual(sets.filter((s) => s.dayIndex === dayIndex).map((s) => s.id).sort());
    }
  });
  it('full Friday (44 sets, 5 stages) with onePage:false gives 2 pages with every set once', () => {
    const m = build({ mode: 'full', picks: pick(friday, 6), onePage: false });
    expect(m.pages).toHaveLength(2);
    expect(ids(m).sort()).toEqual(friday.map((s) => s.id).sort());
    const [a, b] = [grid(m, 0), grid(m, 1)];
    expect(a.hourU).toBe(b.hourU);
    expect(a.endMinute).toBe(b.startMinute);
    expect(a.startMinute % 60).toBe(0);
    expect(a.columns).toHaveLength(5);
    for (const p of [a, b]) {
      expect(p.gridY + ((p.endMinute - p.startMinute) / 60) * p.hourU).toBeLessThanOrEqual(contentEndU(m) + 1e-6);
    }
    m.pages.forEach((_, i) => {
      expect(linesOf(m, i).join(' ')).toContain('Full lineup');
      expect(linesOf(m, i).join(' ')).toContain(`${i + 1} of 2`);
    });
  });
  it('highlights picks and flags sets cut by a page edge as carry-overs', () => {
    const picks = pick(friday, 6);
    const m = build({ mode: 'full', picks, onePage: false });
    const blocks = m.pages.flatMap((p) => p.grid!.blocks);
    expect(new Set(blocks.filter((b) => b.picked).map((b) => b.setId))).toEqual(new Set(Object.keys(picks)));
    expect(blocks.filter((b) => !b.picked).every((b) => b.fill === m.palette.surface)).toBe(true);
    const cut = grid(m, 1).startMinute;
    const carried = grid(m, 1).blocks.filter((b) => b.carryOver);
    for (const c of carried) {
      expect(c.carryLabel).toMatch(/^↑ /);
      expect(c.y).toBeCloseTo(grid(m, 1).gridY);
      const start = friday.find((s) => s.id === c.setId)!.startTime;
      expect(parseInt(start, 10) * 60 + parseInt(start.slice(3), 10)).toBeLessThan(cut);
    }
    expect(m.pages[1]!.setIds.some((id) => carried.some((c) => c.setId === id))).toBe(false);
  });
  it('the one image option forces a single page', () => {
    const m = build({ mode: 'full', picks: pick(friday, 3), onePage: true });
    expect(m.pages).toHaveLength(1);
    expect(ids(m)).toHaveLength(44);
  });
  it('2 stages for an afternoon fit one page and show time inline', () => {
    const two = friday.filter((s) => ['kinetic-field', 'bacardi'].includes(s.stageId) && s.startTime < '19:00' && s.endTime <= '19:00');
    const m = build({ mode: 'stages', sets: two, stageIds: ['kinetic-field', 'bacardi'] });
    expect(m.pages).toHaveLength(1);
    expect(grid(m).columns).toHaveLength(2);
    expect(said(m)).toContain('2 stages');
    const withText = grid(m).blocks.filter((b) => b.textMode === 'full');
    expect(withText.length).toBeGreaterThan(0);
    expect(withText.every((b) => b.inlineTime !== null)).toBe(true);
  });
  it('stages mode keeps only the chosen stages', () => {
    const m = build({ mode: 'stages', stageIds: ['neon-garden'] });
    expect(grid(m).columns.map((c) => c.stageId)).toEqual(['neon-garden']);
    expect(ids(m).sort()).toEqual(friday.filter((s) => s.stageId === 'neon-garden').map((s) => s.id).sort());
  });
  it('late sets stay on the same day and draw a dashed midnight line', () => {
    const late: FestivalSet[] = [
      { ...friday[0]!, id: 'x1', startTime: '22:00', endTime: '23:30', stageId: 'bacardi' },
      { ...friday[1]!, id: 'x2', startTime: '00:30', endTime: '02:00', stageId: 'bacardi' },
    ];
    const m = build({ mode: 'full', sets: late });
    const g = grid(m);
    expect(g.hours.some((h) => h.dashed && h.label === '12a')).toBe(true);
    expect(ids(m).sort()).toEqual(['x1', 'x2']);
    expect(g.blocks.find((b) => b.setId === 'x2')!.y).toBeGreaterThan(g.blocks.find((b) => b.setId === 'x1')!.y);
  });
  it('picked blocks use readable ink; sunlight adds an outline; must gets a ring', () => {
    const id = friday[0]!.id;
    const m = build({ mode: 'full', picks: { [id]: 'must' }, theme: 'light' });
    const b = m.pages.flatMap((p) => p.grid!.blocks).find((x) => x.setId === id)!;
    expect(b.outline).toBe('#0b0b12');
    expect(b.ring).toBe(true);
    expect(contrastRatio(b.ink, b.fill)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('defaultScheduleImageDay with a mode', () => {
  it('full needs sets, not picks', () => {
    expect(defaultScheduleImageDay({ sets, picks: undefined, selectedDay: 1 })).toBeNull();
    expect(defaultScheduleImageDay({ sets, picks: undefined, selectedDay: 1, mode: 'full' })).toBe(1);
  });

  describe('lock-screen polish', () => {
    const fullFriday = () => build({ mode: 'full', picks: pick(friday, 6) });

    it('5-column grid blocks never end a line in an ellipsis', () => {
      for (const p of fullFriday().pages) {
        for (const b of p.grid!.blocks) {
          for (const line of b.artistLines) expect(line).not.toContain('…');
        }
      }
    });
    it('a long single word breaks with hyphens in a 5-column block, or moves to a footnote', () => {
      const long = { ...sets.find((s) => s.dayIndex === 0)!, id: 'long', artist: 'Supercalifragilisticexpialidocious', startTime: '16:00', endTime: '18:00' };
      const m = build({ sets: [long, ...sets], mode: 'full', onePage: true, picks: {} });
      const b = grid(m).blocks.find((x) => x.setId === 'long')!;
      expect(b.artistLines.join('').replace(/-/g, '')).toBe(b.note === null ? 'Supercalifragilisticexpialidocious' : String(b.note));
      expect(b.artistLines.join('')).not.toContain('…');
      expect(b.artistSizeU).toBeGreaterThanOrEqual(2.2);
    });
    it('sizes the time column to fit the widest time, so every name starts at one line right of it', () => {
      const late = { ...sets.find((s) => s.dayIndex === 0)!, id: 'late', artist: 'Late One', startTime: '22:30', endTime: '23:30' };
      const m = build({ sets: [late, ...sets], picks: { ...pick(friday, 3), late: 'must' } });
      const end = Math.max(...texts(m).filter((t) => t.t === 'PM' || t.face === 'time').map((t) => t.x + widthOf(t.t, t.s, t.face)));
      expect(new Set(names(m).map((t) => t.x)).size).toBe(1);
      expect(linesOf(m)).toContain('10:30');
      expect(names(m)[0]!.x).toBeGreaterThan(end);
    });
    it('a two-word name wraps onto extra lines in a short tile, or moves to a footnote', () => {
      const two = { ...sets.find((s) => s.dayIndex === 0)!, id: 'two', artist: 'Adventure Club Sunset', startTime: '16:00', endTime: '17:00' };
      const m = build({ sets: [two, ...sets], mode: 'full', onePage: true, picks: {} });
      const b = grid(m).blocks.find((x) => x.setId === 'two')!;
      if (b.note === null) expect(b.artistLines.join(' ')).toBe(b.artist);
      else expect(grid(m).notes.find((n) => n.n === b.note)!.text).toContain('Adventure Club Sunset');
    });
    it('reserves the legend below the last hour label', () => {
      const m = fullFriday();
      for (const p of m.pages) {
        const g = p.grid!;
        const lastHour = g.hours.at(-1)!;
        expect(g.legendX).toBeGreaterThanOrEqual(m.sideU + g.gutterWidth);
        expect(g.legendY).toBeGreaterThanOrEqual(lastHour.y);
        expect(g.legendY + 3).toBeLessThanOrEqual(contentEndU(m) + 1e-6);
      }
    });
    it('starts every page below the clock, and its rows or its grid below the head', () => {
      const saturday = sets.filter((s) => s.dayIndex === 1);
      for (const [picks, dayIndex] of [[pick(friday, 14), 0], [spread(30), 0], [pick(saturday, 36), 1]] as const) {
        for (const mode of ['picks', 'full'] as const) {
          const m = build({ picks, mode, dayIndex });
          expect(m.pages.length).toBeGreaterThan(0);
          m.pages.forEach((p, i) => {
            const head = texts(m, i).filter((t) => t.face === 'title' || t.t.includes('EDC'));
            expect(head.length).toBeGreaterThanOrEqual(2);
            for (const t of head) {
              expect(t.base - 0.68 * t.s).toBeGreaterThanOrEqual(0.38 * heightU(m) - 1e-6);
              expect(t.s).toBeGreaterThanOrEqual(3.15);
              expect(t.t).not.toMatch(/until|\n/);
            }
            const headEnd = Math.max(...head.map((t) => t.base));
            const first = p.grid ? p.grid.headerY : Math.min(...times(m, i).map((t) => t.base - 0.703 * t.s));
            expect(first).toBeGreaterThan(headEnd);
          });
        }
      }
    });
    it('a two-line row is taller than a one-line row', () => {
      const act = (id: string, artist: string, startTime: string) => ({ ...friday[0]!, id, artist, startTime, endTime: '' });
      const day = [act('a', 'Dom Dolla B2B John Summit B2B Mau P', '18:00'), act('b', 'Kream', '18:30'), act('c', 'Alok', '19:00')];
      const m = build({ sets: day, picks: { a: 'want-to-see', b: 'want-to-see', c: 'want-to-see' } });
      expect(names(m).length).toBeGreaterThan(3);
      const [a, b, c] = times(m).map((t) => t.base) as [number, number, number];
      expect(b - a).toBeGreaterThan(c - b);
      for (const t of names(m)) expect(t.t.endsWith('-')).toBe(false);
    });
  });
});

describe('clashes, names and emphasis', () => {
  const at = (id: string, artist: string, stageId: string, startTime: string, endTime: string): FestivalSet => ({
    ...friday[0]!, id, artist, stageId, startTime, endTime,
  });
  const late = [
    at('a', 'Chris Lorenzo', 'stereo-bloom', '22:30', '23:45'),
    at('b', 'Kaskade', 'kinetic-field', '23:30', '00:45'),
    at('c', 'Josh Baker', 'neon-garden', '23:30', '01:00'),
    at('d', 'Sub Focus', 'circuit-grounds', '00:15', '01:15'),
    at('e', 'Eric Prydz', 'kinetic-field', '01:00', '02:30'),
    at('f', 'Early Act', 'bacardi', '20:00', '21:00'),
  ];
  const all = (chosen: FestivalSet[]) => Object.fromEntries(chosen.map((s, i) => [s.id, cycle[i % 3]!]));

  it('past midnight: 11:30 PM, 12:15 AM and 1:00 AM read in order, and a bar joins each row to the row it clashes with', () => {
    const m = build({ sets: late, picks: all(late) });
    expect(m.pages).toHaveLength(1);
    const drawn = texts(m);
    const clock = drawn.flatMap((t, i) => (t.face === 'time' ? [`${t.t} ${drawn[i + 1]!.t}`] : []));
    expect(clock).toEqual(['8:00 PM', '10:30 PM', '11:30 PM', '11:30 PM', '12:15 AM', '1:00 AM']);
    const row = times(m).map((t) => t.base);
    const title = drawn.find((t) => t.t.startsWith('After midnight'))!.base;
    expect(title).toBeGreaterThan(row[3]!);
    expect(title).toBeLessThan(row[4]!);
    // The title of the night does not break the run of rows, and the early act has no bar.
    const { bars } = m.pages[0]!.poster;
    expect(bars).toHaveLength(4);
    bars.forEach((bar, i) => {
      expect(bar.y).toBeGreaterThan(row[i + 1]! - times(m)[i + 1]!.s);
      expect(bar.y).toBeLessThan(row[i + 1]!);
      expect(bar.y + bar.h).toBeGreaterThan(row[i + 2]! - times(m)[i + 2]!.s);
      expect(bar.y + bar.h).toBeLessThan(row[i + 2]!);
      expect(bar.x).toBeGreaterThanOrEqual(4);
    });
  });
  it('the clash colour is neutral: only the ink of the rows and the fold under it', () => {
    const pair = [late[1]!, late[2]!];
    for (const theme of ['dark', 'light'] as const) {
      // Two picks draw the words on a solid bar; six draw them without one.
      for (const day of [pair, late]) {
        const { poster } = build({ sets: day, picks: all(day), theme }).pages[0]!;
        const ink = theme === 'dark' ? '#ffffff' : '#0b0b12';
        const under = colourUnder(poster);
        const tags = poster.texts.filter((t) => /clash/i.test(t.t));
        expect(tags.length).toBeGreaterThan(0);
        for (const t of tags) {
          const cloth = [...poster.paths.map((p) => p.fill), ink, '#ffffff'];
          expect(cloth).toContain(t.fill);
          expect(contrastRatio(t.fill, under([t.x, t.base]))).toBeGreaterThanOrEqual(4.5);
          if (day === pair) expect(under([t.x, t.base])).toBe(ink);
        }
        expect(poster.icons.filter((i) => i.icon === 'clash').map((i) => i.color)).toEqual(tags.map((t) => t.fill));
      }
    }
  });
  it('Must, Want and Maybe: told by weight, shape and word, never by colour alone', () => {
    const m = build({ picks: pick(friday, 3) });
    const { icons } = m.pages[0]!.poster;
    expect([...new Set(names(m).map((t) => t.face))].sort()).toEqual(['maybe', 'must', 'want']);
    expect([...icons].map((i) => [i.icon, i.solid]).sort()).toEqual([['maybe', false], ['must', true], ['want', false]]);
    for (const word of ['Must', 'Want', 'Maybe']) expect(linesOf(m)).toContain(word);
    expect(new Set([...names(m).map((t) => t.fill), ...icons.map((i) => i.color)])).toEqual(new Set(['#ffffff']));
  });
  it('long and B2B names shrink before they hyphenate, and no name ends in an ellipsis', () => {
    const acts = [
      at('n1', 'Interplanetary Criminal', 'stereo-bloom', '18:00', '19:00'),
      at('n2', 'Bullet Tooth B2B Sidney Charles', 'stereo-bloom', '19:00', '20:00'),
      at('n3', 'Dom Dolla B2B John Summit B2B Mau P', 'kinetic-field', '20:00', '21:30'),
      at('n4', 'Luke Dean B2B George Smeddles', 'bacardi', '22:30', '23:30'),
      at('n5', 'Supercalifragilisticexpialidocious', 'neon-garden', '23:30', '23:59'),
    ];
    for (const n of [4, 5]) {
      const m = build({ sets: acts.slice(0, n), picks: all(acts.slice(0, n)) });
      // Every line in order gives every name back, so no name has a hyphen or an ellipsis of its own.
      expect(m.pages.flatMap((_, i) => names(m, i).map((t) => t.t)).join(' ')).toBe(acts.slice(0, n).map((s) => s.artist).join(' '));
      // Only the word that is wider than its line at 4.2u is smaller, because no name is cut or hyphenated.
      m.pages.forEach((_, i) => names(m, i).forEach((t) => expect(t.s, t.t).toBeGreaterThanOrEqual(t.t === 'Supercalifragilisticexpialidocious' ? 3.15 : 4.2)));
    }
    const cutLines = wrapArtist('Interplanetary Criminal', 6, 30);
    expect(cutLines.every((l) => !l.includes('…'))).toBe(true);
    expect(cutLines.map((l) => l.replace(/-$/, '')).join('').replace(/ /g, '')).toBe('InterplanetaryCriminal');
  });
  it('keeps a set tag with the name', () => {
    const m = build({ sets: [at('t', 'Alesso (Sunset Set)', 'kinetic-field', '17:28', '18:44')], picks: { t: 'must' } });
    expect(names(m).map((t) => t.t).join(' ')).toBe('Alesso (Sunset Set)');
  });
});

describe('from now', () => {
  const picks = pick(friday, 14);
  it('drops sets that ended by fromMs, using the shared set bounds', () => {
    const fromMs = new Date(2026, 10, 6, 19, 0).getTime();
    const m = build({ picks, fromMs });
    const kept = new Set(ids(m));
    for (const id of Object.keys(picks)) {
      const ended = getSetTimeBounds(sets.find((s) => s.id === id)!, days)!.endMs <= fromMs;
      expect(kept.has(id)).toBe(!ended);
    }
    expect(kept.size).toBeGreaterThan(0);
    expect(kept.size).toBeLessThan(14);
  });
  it('leaves the model unchanged when omitted or before every set', () => {
    const plain = build({ picks });
    expect(build({ picks, fromMs: undefined })).toEqual(plain);
    expect(ids(build({ picks, fromMs: new Date(2026, 10, 6, 6, 0).getTime() }))).toEqual(ids(plain));
  });
  it('drops a whole day in all-days mode once it has ended', () => {
    const both = { ...pick(friday, 2), ...pick(sets.filter((s) => s.dayIndex === 2), 1) };
    const m = build({ picks: both, dayIndex: 'all', fromMs: new Date(2026, 10, 7, 12, 0).getTime() });
    expect(m.pages.map((p) => p.dayIndex)).toEqual([2]);
  });
});

describe('grid legibility', () => {
  it('the legend uses the pick marks of the app, after the square of a picked block', () => {
    const { legend } = grid(build({ mode: 'full', picks: {} }));
    expect(legend).toEqual([
      { mark: 'square', word: 'pick' },
      { mark: PRIORITY_SYMBOLS.must.icon, word: 'must' },
      { mark: PRIORITY_SYMBOLS['want-to-see'].icon, word: 'want' },
      { mark: PRIORITY_SYMBOLS.maybe.icon, word: 'maybe' },
    ]);
  });
  it('grid labels stay at 2.8u and names at the 0.8u shrink floor; the legend sits between the corner buttons; unpicked names are text2', () => {
    for (const onePage of [false, true]) {
      const m = build({ mode: 'full', picks: pick(friday, 6), onePage });
      for (const p of m.pages) {
        const g = p.grid!;
        expect(g.labelSizeU).toBeGreaterThanOrEqual(2.8);
        expect(g.legendX).toBeGreaterThanOrEqual(26);
        expect(g.legendX + g.legendWidth).toBeLessThanOrEqual(74);
        for (const b of g.blocks) {
          if (b.note === null) expect(b.artistSizeU).toBeGreaterThanOrEqual(0.8);
          if (!b.picked) expect(b.ink).toBe(m.palette.text2);
        }
      }
    }
  });
  it('a short carry-over block keeps the name and drops the start time', () => {
    const m = build({ mode: 'full', picks: pick(friday, 6), onePage: false });
    for (const b of grid(m, 1).blocks.filter((x) => x.carryOver)) {
      expect(b.carryLabel).toBe(b.height < 7.6 ? `↑ ${b.artist}` : `↑ ${b.time} ${b.artist}`);
    }
  });
});

describe('full-day grid on every EDC day', () => {
  const sizes = [[1320, 2868], [1080, 2340]] as const;
  const eachCase = (check: (m: Model, day: number, canvas: 'lockscreen' | 'poster', size: readonly [number, number], clock: 'normal' | 'big' | 'widgets') => void) => {
    for (const day of [0, 1, 2]) {
      for (const canvas of ['lockscreen', 'poster'] as const) {
        for (const clock of ['normal', 'big', 'widgets'] as const) {
          for (const size of sizes) {
            const m = build({ mode: 'full', picks: {}, dayIndex: day, canvas, clock, width: size[0], height: size[1] });
            check(m, day, canvas, size, clock);
          }
        }
      }
    }
  };
  const blocksOf = (m: Model) => grid(m).blocks;
  const rebuild = (lines: string[]) =>
    lines.reduce((out, l) => (out.endsWith('-') ? out.slice(0, -1) + l : out.endsWith('/') ? out + l : out ? `${out} ${l}` : l), '');

  it('keeps want and maybe names clear of the corner mark', () => {
    const m = build({ mode: 'full', picks: pick(friday, 9), dayIndex: 0, canvas: 'lockscreen', width: 1320, height: 2868 });
    for (const b of grid(m).blocks) {
      const marked = b.priority === 'want-to-see' || b.priority === 'maybe';
      expect(b.x + b.width - (b.textX + b.textWidth)).toBeGreaterThanOrEqual((marked ? 2.8 : 0.4) - 1e-6);
    }
  });
  it('shrinks names to fit instead of footnoting them, one image per day', () => {
    eachCase((m) => {
      expect(m.pages).toHaveLength(1);
      const bs = grid(m).blocks;
      expect(bs.filter((b) => b.note !== null)).toEqual([]);
      expect(Math.min(...bs.map((b) => b.artistSizeU))).toBeGreaterThanOrEqual(1.4);
    });
  });
  it('keeps the same smallest name on every phone when the festival has a short or a long name', () => {
    for (const name of ['ARC', 'Moonlit Orchard Music & Arts Festival']) {
      for (const { width, height } of LOCKSCREEN_PRESETS) {
        for (const clock of ['normal', 'big', 'widgets'] as const) {
          for (const dayIndex of [0, 1, 2]) {
            const at = `${name} ${width}x${height} ${clock} ${dayIndex}`;
            const m = build({ festival: { ...base.festival, name }, mode: 'full', picks: {}, dayIndex, clock, width, height });
            expect(m.pages, at).toHaveLength(1);
            const bs = grid(m).blocks;
            expect(bs.filter((b) => b.note !== null), at).toEqual([]);
            expect(Math.min(...bs.map((b) => b.artistSizeU)), at).toBeGreaterThanOrEqual(1.4);
            // The head still says the day, the whole festival name, the date and what the grid shows.
            const day = ['Friday', 'Saturday', 'Sunday'][dayIndex]!;
            const head = linesOf(m).join(' ');
            for (const word of [day, name, `Nov ${6 + dayIndex}`, 'Full lineup']) expect(head, at).toContain(word);
            expect(posterFaults(m.pages[0]!.poster, 3.15), at).toEqual([]);
          }
        }
      }
    }
  });
  // The name of medium length fits on one line under the day; the long one does not.
  it.each(['Forbidden Kingdom 2027', 'Moonlit Orchard Music & Arts Festival'])('a long day label with a long festival name keeps every word of the head and the same smallest name (%s)', (name) => {
    const label = 'Day 1 - Opening Night';
    const longDays = days.map((d) => ({ ...d, label }));
    for (const { width, height } of LOCKSCREEN_PRESETS) {
      for (const clock of ['normal', 'big', 'widgets'] as const) {
        for (const dayIndex of [0, 1, 2]) {
          for (const onePage of [true, false]) {
            const at = `${width}x${height} ${clock} ${dayIndex} ${onePage}`;
            const m = build({ festival: { ...base.festival, name }, days: longDays, mode: 'full', picks: {}, dayIndex, clock, width, height, onePage });
            m.pages.forEach((p, i) => {
              const count = m.pages.length > 1 ? [`${i + 1} of ${m.pages.length}`] : [];
              for (const word of [label, name, `Nov ${6 + dayIndex}`, 'Full lineup', ...count]) expect(linesOf(m, i).join(' '), at).toContain(word);
              // A set that a cut between two images leaves as a sliver has its name on the other image.
              if (onePage) expect(Math.min(...p.grid!.blocks.map((b) => b.artistSizeU)), at).toBeGreaterThanOrEqual(1.4);
              expect(p.poster.texts.find((t) => t.face === 'title')!.s, at).toBeGreaterThanOrEqual(4.8);
              expect(posterFaults(p.poster, 3.15), at).toEqual([]);
            });
          }
        }
      }
    }
    // Longer still, the words wrap under the day.
    for (const clock of ['normal', 'big', 'widgets'] as const) {
      const m = build({ festival: { ...base.festival, name }, days: days.map((d) => ({ ...d, label: `${label} of the Long Weekend` })), mode: 'full', clock });
      for (const word of ['Weekend', name, 'Nov 6', 'Full lineup']) expect(linesOf(m).join(' '), clock).toContain(word);
      expect(posterFaults(m.pages[0]!.poster, 3.15), clock).toEqual([]);
    }
  });
  it('keeps the day large when only a few picks are drawn', () => {
    const size = (label: string, n: number) => texts(build({ days: days.map((d) => ({ ...d, label })), picks: pick(friday, n) })).find((t) => t.face === 'title')!.s;
    expect(size('Friday', 1)).toBeGreaterThanOrEqual(10);
    expect(size('Day 1 - Opening Night', 9)).toBeGreaterThanOrEqual(7);
  });
  it('keeps the smallest name of a day where every set is rated the same', () => {
    // Want and Maybe have a mark in the corner, which takes width from the name.
    const smallest = { normal: { must: 1.6, 'want-to-see': 1.4, maybe: 1.4 }, big: { must: 1.6, 'want-to-see': 1.4, maybe: 1.4 }, widgets: { must: 1.4, 'want-to-see': 1.2, maybe: 1.2 } };
    for (const name of ['EDC Orlando 2026', 'Moonlit Orchard Music & Arts Festival']) {
      for (const { width, height } of LOCKSCREEN_PRESETS) {
        for (const clock of ['normal', 'big', 'widgets'] as const) for (const priority of cycle) for (const dayIndex of [0, 1, 2]) {
          const at = `${name} ${width}x${height} ${clock} ${priority} ${dayIndex}`;
          const picks = Object.fromEntries(sets.map((s) => [s.id, priority]));
          const bs = grid(build({ festival: { ...base.festival, name }, mode: 'full', picks, dayIndex, clock, width, height })).blocks;
          expect(bs.filter((b) => b.note !== null), at).toEqual([]);
          expect(Math.min(...bs.map((b) => b.artistSizeU)), at).toBeGreaterThanOrEqual(smallest[clock][priority]);
        }
      }
    }
  });
  it('moves a name to a footnote when only text under 0.8u would hold it', () => {
    // Longer sets step by step, so one of them is just too short for the smallest text.
    const sizesDrawn = [15, 20, 25, 30, 35, 40, 45].map((minutes) => {
      const artist = 'Skull Machine (Black Tiger Sex Machine x Kai Wachi) and Friends';
      const long = { ...sets.find((s) => s.dayIndex === 0)!, id: 'long', artist, startTime: '16:00', endTime: `16:${minutes}` };
      const rest = sets.filter((s) => s.stageId !== long.stageId);
      const m = build({ sets: [long, ...rest], mode: 'full', onePage: true, picks: {}, dayIndex: 0, clock: 'widgets' });
      const b = grid(m).blocks.find((x) => x.setId === 'long')!;
      if (b.note !== null) {
        expect(grid(m).notes.find((n) => n.n === b.note)!.text).toContain(artist);
        return null;
      }
      expect(b.artistSizeU, `${minutes} minutes`).toBeGreaterThanOrEqual(0.8);
      return b.artistSizeU;
    });
    expect(sizesDrawn[0]).toBeNull();
    expect(sizesDrawn.at(-1)).not.toBeNull();
  });
  it('draws every set of the day once, on one image except a dense lock-screen day', () => {
    eachCase((m, day, canvas) => {
      if (m.pages.length > 1) expect(canvas).toBe('lockscreen');
      expect(m.pages.length).toBeLessThanOrEqual(2);
      const blocks = m.pages.flatMap((_, i) => grid(m, i).blocks);
      const want = sets.filter((s) => s.dayIndex === day).map((s) => s.id).sort();
      expect([...new Set(blocks.filter((b) => !b.carryOver).map((b) => b.setId))].sort()).toEqual(want);
      if (m.pages.length === 1) expect(blocks.some((b) => b.carryOver)).toBe(false);
    });
  });
  it('keeps blocks in one column from overlapping', () => {
    eachCase((m) => {
      for (const c of grid(m).columns) {
        const col = blocksOf(m).filter((b) => b.stageId === c.stageId).sort((a, b) => a.y - b.y);
        col.slice(1).forEach((b, i) => expect(b.y).toBeGreaterThanOrEqual(col[i]!.y + col[i]!.height - 1e-6));
      }
    });
  });
  it('gives each block a footnote marker or text that passes the width check and fits its height', () => {
    eachCase((m) => {
      for (const b of blocksOf(m)) {
        if (b.note !== null) continue;
        for (const line of b.artistLines) expect(wordWidthU(line, b.artistSizeU)).toBeLessThanOrEqual(b.textWidth + 1e-6);
        // Roomy blocks fit with the 1.2u allowance; short blocks shrink with tight padding top and bottom.
        const pad = b.textPadU >= 0.8 ? 1.2 : 2 * b.textPadU;
        expect(b.artistLines.length * b.artistSizeU * 1.12 + pad).toBeLessThanOrEqual(b.height + 1e-6);
        expect(b.artistSizeU).toBeGreaterThanOrEqual(0.8);
      }
    });
  });
  it('rebuilds the display name from the lines with hyphen breaks removed', () => {
    eachCase((m) => {
      for (const b of blocksOf(m)) {
        if (b.note === null) expect(rebuild(b.artistLines)).toBe(artistDisplayName(sets.find((s) => s.id === b.setId)!, 'B2B'));
      }
    });
  });
  it('lists every footnote with its full name', () => {
    eachCase((m) => {
      const g = grid(m);
      const marked = blocksOf(m).filter((b) => b.note !== null);
      expect(g.notes.map((n) => n.n)).toEqual(marked.map((b) => b.note));
      for (const b of marked) expect(g.notes.find((n) => n.n === b.note)!.text).toContain(` ${b.artist} `);
    });
  });
  it('keeps footnotes inside the content area, and clear of the corner buttons unless inside the safe band', () => {
    eachCase((m) => {
      const g = grid(m);
      const cornerSafeU = 0.86 * heightU(m);
      for (const n of g.notes) {
        const bottom = n.y + n.lines.length * g.noteRowU;
        expect(bottom).toBeLessThanOrEqual(contentEndU(m) + 1e-6);
        expect(n.x + n.width).toBeLessThanOrEqual(100 - m.sideU + 1e-6);
        if (bottom > cornerSafeU + 1e-6) {
          expect(n.x).toBeGreaterThanOrEqual(g.legendX - 1e-6);
          expect(n.x + n.width).toBeLessThanOrEqual(g.legendX + g.legendWidth + 1e-6);
        }
      }
    });
  });
  it('breaks a word at a hyphen only when it does not fit whole at 1.8u, on both canvases', () => {
    let broken = 0;
    eachCase((m) => {
      for (const b of blocksOf(m)) {
        if (b.note !== null) continue;
        const words = artistDisplayName(sets.find((s) => s.id === b.setId)!, 'B2B').split(/\s+/);
        const drawn = new Set(b.artistLines.flatMap((l) => l.split(' ')));
        for (const w of words.filter((word) => !drawn.has(word))) {
          broken += 1;
          expect(wordWidthU(w, 1.8)).toBeGreaterThan(b.textWidth);
        }
      }
    });
    expect(broken).toBeGreaterThan(0);
    expect(fitBlockText('Afrojack', 4, 2.2, 14.2, 9)!.lines).toEqual(['Afrojack']);
  });
  it('shrinks a long name to 1.8u before it breaks a word', () => {
    // 14.16u is the text width of a block in a five-column day. At 2.2u, the old floor, none of the three fits.
    for (const name of ['Allnightkev', 'ALLEYCVT', 'Alison Wonderland']) {
      const fit = fitBlockText(name, 4, 2.2, 14.16, 20)!;
      expect(fit.lines).toEqual(name.split(' '));
      expect(fit.sizeU).toBeGreaterThanOrEqual(1.8);
      expect(fit.sizeU).toBeLessThan(2.2);
    }
    // Only the word that is too long even then may break.
    const { lines } = fitBlockText('Interplanetary Criminal', 4, 2.0, 14.16, 25)!;
    expect(lines.at(-1)).toBe('Criminal');
    expect(lines.slice(0, -1).map((l) => l.replace(/-$/, '')).join('')).toBe('Interplanetary');
  });
  it('sizes the footnote marker to its block', () => {
    eachCase((m) => {
      for (const b of blocksOf(m)) if (b.note !== null && b.height >= 1.4) expect(b.artistSizeU * 1.12 + 1.2).toBeLessThanOrEqual(b.height + 1e-6);
    });
  });
  it('the poster starts at the top with no clock gap, on a flag that flies out of the top of the page', () => {
    const m = build({ mode: 'full', picks: {}, canvas: 'poster', clock: 'widgets' });
    expect(texts(m)[0]!.base - 0.68 * texts(m)[0]!.s).toBeCloseTo(POSTER_TOP_U);
    const under = colourUnder(m.pages[0]!.poster);
    const head = clockHead(posterBand('EDC Orlando 2026').hue);
    expect([under([50, 0]), under([98, 0])]).toEqual([head, head]);
    // The wallpaper leaves the clock its room.
    expect(colourUnder(build({ mode: 'full', picks: {} }).pages[0]!.poster)([98, 0])).toBe('#0a0a0a');
  });
  it('a past-midnight set sits below the 24:00 line', () => {
    const late: FestivalSet[] = [
      { ...friday[0]!, id: 'x1', startTime: '22:00', endTime: '23:30', stageId: 'bacardi' },
      { ...friday[1]!, id: 'x2', startTime: '00:30', endTime: '02:00', stageId: 'bacardi' },
    ];
    const g = grid(build({ mode: 'full', sets: late, picks: {} }));
    const midnight = g.hours.find((h) => h.dashed)!;
    expect(g.blocks.find((b) => b.setId === 'x2')!.y).toBeGreaterThan(midnight.y);
  });
  it('weighs maybe below want below must, with readable ink', () => {
    const three = friday.filter((s) => s.stageId === 'kinetic-field').slice(0, 3);
    const picks: Record<string, Priority> = { [three[0]!.id]: 'maybe', [three[1]!.id]: 'want-to-see', [three[2]!.id]: 'must' };
    for (const theme of ['dark', 'light'] as const) {
      const m = build({ mode: 'full', picks, theme });
      const [maybe, want, must] = three.map((s) => blocksOf(m).find((b) => b.setId === s.id)!);
      const weight = (b: typeof maybe) => contrastRatio(b!.fill, m.palette.surface);
      expect(weight(maybe)).toBeLessThan(weight(want));
      expect(weight(want)).toBeLessThanOrEqual(weight(must));
      expect([maybe!.ring, want!.ring, must!.ring]).toEqual([false, false, true]);
      for (const b of [maybe, want, must]) expect(contrastRatio(b!.ink, b!.fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
