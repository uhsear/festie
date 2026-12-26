import { describe, expect, it } from 'vitest';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { onePoster } from './dayPoster';
import { artistDisplayName } from './format';
import { EDC_SETS, EDC_STAGES } from './lockscreen.fixture';
import type { LockscreenInput, LockscreenPictures } from './lockscreen';
import { buildLockscreenPictures, contrastRatio, fitBlockText, lockscreenHasSets, lockscreenSizeFromScreen, wordWidthU } from './lockscreenModel';
import { posterFaults } from './posterChecks.fixture';
import { widthOf } from './posterType';
import { buildScheduleImageModel } from './scheduleImage';

const stages: Stage[] = EDC_STAGES.map(([id, name, color]) => ({ id, name, color, festivalId: 'f', createdAt: '', updatedAt: '' }));
const sets: FestivalSet[] = EDC_SETS.map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
}));
const days: FestivalDay[] = ['Friday', 'Saturday', 'Sunday'].map((label, i) => ({
  id: `d${i}`, festivalId: 'f', date: `2026-11-0${6 + i}`, label, dayIndex: i, createdAt: '', updatedAt: '',
}));
const ofDay = (dayIndex: number) => sets.filter((s) => s.dayIndex === dayIndex);
const CYCLE: Priority[] = ['must', 'want-to-see', 'maybe'];
const spread = (n: number, dayIndex = 0): Record<string, Priority> => {
  const all = ofDay(dayIndex);
  return Object.fromEntries(Array.from({ length: n }, (_, i) => [all[Math.floor((i * all.length) / n)]!.id, CYCLE[i % 3]!]));
};
const make = (id: string, startTime: string, endTime: string, over: Partial<FestivalSet> = {}): FestivalSet => ({
  ...sets[0]!, id, artist: `Artist ${id}`, startTime, endTime, ...over,
});

const H = (2556 / 1179) * 100;
const base: LockscreenInput = {
  festival: { name: 'EDC Orlando 2026', b2bSeparator: 'B2B' },
  sets, stages, days, picks: {}, dayIndex: 0, mode: 'picks', theme: 'dark',
  width: 1179, height: 2556, savedAt: new Date(2026, 10, 3, 14, 41),
};
const build = (over: Partial<LockscreenInput>) => buildLockscreenPictures({ ...base, ...over });
const texts = (m: LockscreenPictures) => m.pages.flatMap((p) => p.poster.texts.map((t) => t.t));
const ids = (m: LockscreenPictures) => m.pages.flatMap((p) => p.setIds);

describe('lock screen, picks', () => {
  it('shows every pick of the day in time order, below the clock, for each clock size', () => {
    const picks = spread(12);
    for (const [clock, top] of [['normal', 0.38], ['big', 0.45], ['widgets', 0.5]] as const) {
      const m = build({ picks, clock });
      expect([...ids(m)].sort()).toEqual(Object.keys(picks).sort());
      const starts = ids(m).map((id) => sets.find((s) => s.id === id)!.startTime);
      expect(starts).toEqual([...starts].sort());
      for (const p of m.pages) {
        expect(p.grid).toBeNull();
        expect(p).toMatchObject({ day: 'Friday', dayIndex: 0 });
        expect(posterFaults(p.poster, 3.15)).toEqual([]);
        for (const t of p.poster.texts) expect(t.base - t.s).toBeGreaterThan(top * H - 3);
      }
    }
    expect(build({ picks, tallClock: true })).toEqual(build({ picks, clock: 'big' }));
  });
  it('fits a 16:9 phone: every pick, the Festie name and the "Saved" line are on the picture', () => {
    const size = lockscreenSizeFromScreen(375, 667, 2);
    expect(size).toEqual({ width: 750, height: 1334 });
    const bottom = (size.height / size.width) * 100;
    for (const n of [1, 9, 12]) for (const clock of ['normal', 'big', 'widgets'] as const) {
      const m = build({ ...size, picks: spread(n), clock });
      expect([...ids(m)].sort()).toEqual(Object.keys(spread(n)).sort());
      for (const { poster } of m.pages) {
        expect(posterFaults(poster, 3.15), `${n} picks, ${clock}`).toEqual([]);
        expect(poster.texts.find((t) => t.t.startsWith('Saved'))!.base).toBeLessThan(bottom);
        expect(poster.logo.y + poster.logo.height).toBeLessThan(bottom);
      }
    }
    for (const clock of ['normal', 'big', 'widgets'] as const) {
      const m = build({ ...size, mode: 'full', clock });
      expect([...new Set(ids(m))].sort()).toEqual(ofDay(0).map((s) => s.id).sort());
      for (const { poster, grid } of m.pages) {
        expect(posterFaults(poster, 3.15), `full, ${clock}`).toEqual([]);
        expect(grid!.hours.at(-1)!.y, clock).toBeLessThan(poster.logo.y);
      }
    }
  });
  it('keeps only the chosen ratings, and says "Must-sees" for Must alone', () => {
    const picks = spread(9);
    const must = build({ picks, priorities: ['must'] });
    expect(ids(must).map((id) => picks[id])).toEqual(['must', 'must', 'must']);
    expect(texts(must).join(' ')).toContain('Must-sees');
    const two = build({ picks, priorities: ['must', 'maybe'] });
    expect(ids(two)).toHaveLength(6);
    expect(texts(two).join(' ')).not.toContain('Must-sees');
  });
  it('drops sets that ended by fromMs', () => {
    const picks = spread(12);
    const fromMs = new Date(2026, 10, 6, 19, 0).getTime();
    const left = ids(build({ picks, fromMs }));
    expect(left.length).toBeGreaterThan(0);
    expect(left).toEqual(ids(build({ picks })).filter((id) => sets.find((s) => s.id === id)!.endTime > '19:00' || sets.find((s) => s.id === id)!.endTime < '06:00'));
  });
  it('all days: one series per day that has picks, each with its own day name', () => {
    const m = build({ dayIndex: 'all', picks: { ...spread(4, 0), ...spread(4, 2) } });
    expect(m.pages.map((p) => [p.day, p.dayIndex])).toEqual([['Friday', 0], ['Sunday', 2]]);
    expect(build({ dayIndex: 'all' })).toMatchObject({ pages: [], empty: true });
  });
  it('lockscreenHasSets tells an empty image without drawing it', () => {
    const picks = spread(4, 0);
    for (const dayIndex of [0, 1, 'all'] as const) {
      for (const over of [{ picks }, {}, { picks, priorities: ['maybe'] }, { mode: 'full' }, { mode: 'stages', stageIds: ['none'] }] as Partial<LockscreenInput>[]) {
        const input = { ...base, ...over, dayIndex };
        expect(lockscreenHasSets(input), JSON.stringify({ ...over, dayIndex })).toBe(!buildLockscreenPictures(input).empty);
      }
    }
    expect(lockscreenHasSets({ ...base, picks })).toBe(true);
    expect(lockscreenHasSets({ ...base, picks, dayIndex: 1 })).toBe(false);
  });
  it('counts picks without a time, says when it was saved, and never names a person', () => {
    const extra = [make('t1', '', ''), make('t2', '', '')];
    const m = build({ sets: [...sets, ...extra], picks: { ...spread(4), t1: 'must', t2: 'maybe' } });
    expect(texts(m)).toEqual(expect.arrayContaining(['+2 picks have no set time yet', 'Saved Nov 3, 2:41 PM']));
    expect(texts(m).join(' ')).not.toMatch(/picks$|My picks|’s/);
  });
  it('ignores the old look and, for picks, the poster canvas', () => {
    const picks = spread(6);
    // An older app can still have `style` in its saved options.
    expect(build({ picks, ...{ style: 'poster' }, canvas: 'poster' })).toEqual(build({ picks }));
  });
});

describe('lock screen, crew', () => {
  it('names who else goes, and says nothing before the crew has loaded', () => {
    const picks = spread(3);
    const [a, b] = Object.keys(picks) as [string, string];
    const member = (userId: string, name: string) => ({ userId, name });
    const crewOverlap = {
      [a]: { members: [member('me', 'Me Myself'), member('1', 'Jordan Lee'), member('2', 'Mia Ito'), member('3', 'Pat Ray'), member('4', 'Sam Kay'), member('5', 'Tim Moe')] },
      [b]: { members: [member('me', 'Me Myself')] },
    } as unknown as LockscreenInput['crewOverlap'];
    const loaded = texts(build({ mode: 'crew', picks, crewOverlap, crewLoaded: true, selfUserId: 'me' }));
    expect(loaded).toContain('with JL, MI, PR +2');
    expect(loaded.filter((t) => t === 'just you')).toHaveLength(2);
    expect(loaded.join(' ')).toContain('Picks + crew');
    expect(texts(build({ mode: 'crew', picks, crewOverlap: {}, crewLoaded: false })).join(' ')).not.toMatch(/just you|with /);
    expect(texts(build({ mode: 'picks', picks, crewOverlap, crewLoaded: true })).join(' ')).not.toMatch(/just you|with JL/);
  });
});

describe('lock screen, grids', () => {
  const cases = [0, 1, 2].flatMap((dayIndex) =>
    (['lockscreen', 'poster'] as const).flatMap((canvas) => (['normal', 'big', 'widgets'] as const).map((clock) => ({ dayIndex, canvas, clock }))),
  );
  it('draws every set of the day on one image, between the head and the Festie name', () => {
    for (const c of cases) {
      const m = build({ ...c, mode: 'full', picks: spread(5, c.dayIndex) });
      const at = JSON.stringify(c);
      expect(m.pages, at).toHaveLength(1);
      const { poster, grid, setIds } = m.pages[0]!;
      expect([...setIds].sort(), at).toEqual(ofDay(c.dayIndex).map((s) => s.id).sort());
      expect(posterFaults(poster, 3.15), at).toEqual([]);
      expect(grid!.headerY, at).toBeGreaterThanOrEqual(poster.gridTop);
      expect(grid!.notes, at).toEqual([]);
      const last = grid!.gridY + (grid!.endMinute - grid!.startMinute) / 60 * grid!.hourU;
      expect(last, at).toBeLessThan(poster.logo.y);
      expect(grid!.legendY + grid!.labelSizeU, at).toBeLessThan(poster.logo.y);
      const top = Math.min(...poster.texts.map((t) => t.base));
      if (c.canvas === 'poster') expect(top, at).toBeLessThan(15);
      else expect(top, at).toBeGreaterThan(0.38 * H);
    }
  });
  it('shows every name in full, at 1.4u or larger, and breaks only words too long for their block', () => {
    for (const c of cases) {
      const grid = build({ ...c, mode: 'full' }).pages[0]!.grid!;
      for (const b of grid.blocks) {
        const name = artistDisplayName(sets.find((s) => s.id === b.setId)!, 'B2B');
        expect(b.artistLines.map((l) => l.replace(/-$/, '')).join('').replace(/\s/g, '')).toBe(name.replace(/-(?=\s|$)|\s/g, ''));
        expect(b.artistSizeU, name).toBeGreaterThanOrEqual(1.4);
        const drawn = new Set(b.artistLines.flatMap((l) => l.split(' ')));
        for (const word of name.split(/\s+/)) if (!drawn.has(word)) expect(wordWidthU(word, 1.8), word).toBeGreaterThan(b.textWidth);
      }
    }
  });
  it('draws a name below the usual size only when no larger size keeps its words whole', () => {
    const size = (artist: string, over: Partial<LockscreenInput>) => {
      const blocks = build({ mode: 'full', dayIndex: 'all', width: 1290, height: 2796, ...over }).pages.flatMap((p) => p.grid!.blocks);
      return blocks.find((b) => b.artist === artist)!.artistSizeU;
    };
    expect(size('Bullet Tooth B2B Sidney Charles', { clock: 'normal' })).toBe(2);
    expect(size('Seeing Double', { clock: 'widgets' })).toBe(2.2);
    for (const c of cases) {
      const usual = c.canvas === 'poster' ? 2 : 2.2;
      for (const b of build({ ...c, mode: 'full' }).pages[0]!.grid!.blocks) {
        if (b.artistSizeU >= usual) continue;
        // The tight space above and below the lines, less under a big clock; fitBlockText itself keeps 1.2u.
        const tight = c.canvas === 'lockscreen' && c.clock !== 'normal' ? 0.1 : 0.4;
        const best = fitBlockText(b.artist, usual, 0.8, b.textWidth, b.height + 1.2 - tight);
        expect(b.artistSizeU, b.artist).toBe(best!.sizeU);
      }
    }
  });
  it('keeps the letters of a name clear of the ring around a pick', () => {
    for (const c of cases) for (const priority of ['must', 'want-to-see', 'maybe'] as const) {
      const picks = Object.fromEntries(ofDay(c.dayIndex).map((s) => [s.id, priority]));
      for (const b of build({ ...c, mode: 'full', picks }).pages[0]!.grid!.blocks) {
        // Measured in a saved picture: 0.18 em free above the capitals and 0.28 em below the last line.
        const top = Math.max(b.textPadU, b.ringU);
        const lines = b.artistLines.length * b.artistSizeU * 1.1 + (b.timeShown ? 2.8 * 1.1 : 0);
        const at = `${JSON.stringify(c)} ${priority} ${b.artist}`;
        expect(top + 0.18 * b.artistSizeU - b.ringU, at).toBeGreaterThanOrEqual(0.15);
        expect(b.height - top - lines + 0.28 * b.artistSizeU - b.ringU, at).toBeGreaterThanOrEqual(0.15);
      }
    }
  });
  it('puts a ring around a Must, and in Daylight around every pick', () => {
    for (const theme of ['dark', 'light'] as const) for (const priority of ['must', 'want-to-see', 'maybe'] as const) {
      const picks = Object.fromEntries(ofDay(0).slice(0, 20).map((s) => [s.id, priority]));
      for (const b of build({ mode: 'full', theme, picks }).pages[0]!.grid!.blocks) {
        const at = `${theme} ${priority} ${b.artist}`;
        if (b.picked && (theme === 'light' || priority === 'must')) expect(b.ringU, at).toBeGreaterThanOrEqual(0.2);
        else expect(b.ringU, at).toBe(0);
      }
    }
  });
  it('keeps the sets of one stage apart, and every hour label and set above the torch and camera buttons', () => {
    for (const c of cases) {
      const at = JSON.stringify(c);
      const { grid } = build({ ...c, mode: 'full' }).pages[0]!;
      for (const column of grid!.columns) {
        const blocks = grid!.blocks.filter((b) => b.stageId === column.stageId).sort((a, b) => a.y - b.y);
        blocks.slice(1).forEach((b, i) => expect(b.y - blocks[i]!.y - blocks[i]!.height, at).toBeGreaterThanOrEqual(0.2 - 1e-6));
      }
      for (const b of grid!.blocks) {
        expect(b.artistLines.length * b.artistSizeU * 1.12 + 2 * Math.min(b.textPadU, 0.6), `${at} ${b.artist}`).toBeLessThanOrEqual(b.height + 1e-6);
        expect(b.x + b.width).toBeLessThanOrEqual(100 - 6 + 1e-6);
      }
      expect(grid!.hours.at(-1)!.y, at).toBeLessThanOrEqual(0.885 * H);
    }
  });
  it('a set cut by the end of an image goes on at the top of the next one, and counts once', () => {
    const { pages } = build({ mode: 'full', onePage: false });
    expect(pages).toHaveLength(2);
    const [first, second] = pages.map((p) => p.grid!);
    expect(second!.startMinute).toBe(first!.endMinute);
    const carried = second!.blocks.filter((b) => b.carryOver);
    expect(carried.length).toBeGreaterThan(0);
    for (const b of carried) {
      expect(b.y).toBeCloseTo(second!.gridY);
      expect(b.carryLabel).toBe(b.height < 7.6 ? `↑ ${b.artist}` : `↑ ${b.time} ${b.artist}`);
      expect(first!.blocks.some((x) => x.setId === b.setId)).toBe(true);
      expect(pages[1]!.setIds).not.toContain(b.setId);
    }
    expect([...pages.flatMap((p) => p.setIds)].sort()).toEqual(ofDay(0).map((s) => s.id).sort());
  });
  it('a name too long for its block at any size moves to a footnote inside the content area', () => {
    const word = 'Supercalifragilisticexpialidocious';
    const crowd = Array.from({ length: 12 }, (_, i) =>
      make(`x${i}`, `${13 + i}:${i % 2 ? '30' : '00'}`.replace('24', '00'), `${13 + i}:${i % 2 ? '35' : '05'}`.replace('24', '00'), { artist: `${word} ${word} ${i}` }),
    );
    const m = build({ mode: 'full', sets: [...sets, ...crowd] });
    for (const { grid } of m.pages) {
      const marked = grid!.blocks.filter((b) => b.note !== null);
      expect(grid!.notes.map((n) => n.n)).toEqual(marked.map((b) => b.note));
      for (const b of marked) expect(grid!.notes.find((n) => n.n === b.note)!.text).toContain(b.artist);
      for (const n of grid!.notes) {
        const bottom = n.y + n.lines.length * grid!.noteRowU;
        expect(bottom).toBeLessThanOrEqual(0.885 * H + 1e-6);
        // Below 0.86 of the height, only the band between the two buttons is free.
        if (bottom > 0.86 * H + 1e-6) expect([n.x >= grid!.legendX - 1e-6, n.x + n.width <= grid!.legendX + grid!.legendWidth + 1e-6]).toEqual([true, true]);
      }
    }
    expect(m.pages.some((p) => p.grid!.notes.length > 0)).toBe(true);
  });
  /** A day with one set per stage, one after the other. */
  const manyStages = (names: string[], artist: string) => ({
    mode: 'full' as const,
    stages: names.map((name, i): Stage => ({ ...stages[0]!, id: `st${i}`, name })),
    sets: names.map((_, i) => make(`m${i}`, `${13 + i}:00`, `${14 + i}:00`, { stageId: `st${i}`, artist })),
  });
  const EIGHT = ['Mainstage', 'Kinetic', 'Circuit', 'Forest', 'The Amphitheatre', 'Cosmic', 'Stereo', '森の舞台'];
  it('fits Chinese, Japanese and emoji names, whose signs are wider than a Latin letter', () => {
    for (const n of [5, 8]) for (const artist of ['王力宏 演唱會 特別版 現場', '夜の本気ダンスパーティー東京', '🔥🎧🎶🎉 Live']) {
      const { blocks } = build(manyStages(EIGHT.slice(0, n), artist)).pages[0]!.grid!;
      expect(blocks).toHaveLength(n);
      for (const b of blocks) for (const line of b.artistLines) {
        expect(widthOf(line, b.artistSizeU, 'must'), `${n} stages, ${line}`).toBeLessThanOrEqual(b.textWidth);
      }
    }
  });
  it('shrinks a stage name to its column and cuts no letter; a name with room keeps the label size', () => {
    const { columns, labelSizeU } = build(manyStages(EIGHT, 'Nala')).pages[0]!.grid!;
    expect(columns.map((c) => c.short)).toEqual(EIGHT.map((name) => name.replace('The ', '')));
    // 2.3u is the dot and its gap in both apps.
    for (const c of columns) expect(2.3 + widthOf(c.short, c.sizeU, 'strong'), c.short).toBeLessThanOrEqual(c.width + 1e-6);
    expect(columns.find((c) => c.short === 'Kinetic')!.sizeU).toBeLessThan(labelSizeU);
    for (const c of build(manyStages(['North', 'South'], 'Nala')).pages[0]!.grid!.columns) expect(c.sizeU).toBe(labelSizeU);
  });
  it('shows the key to the marks only when a set on the image is picked', () => {
    expect(build({ mode: 'full' }).pages[0]!.grid!.showLegend).toBe(false);
    expect(build({ mode: 'full', picks: spread(3) }).pages[0]!.grid!.showLegend).toBe(true);
  });
  it('counts the stages and the images in the head', () => {
    const m = build({ mode: 'stages', stageIds: stages.slice(0, 2).map((s) => s.id) });
    expect(texts(m).join(' ')).toContain('2 stages');
    expect(m.pages[0]!.grid!.columns).toHaveLength(2);
    const split = build({ mode: 'full', onePage: false });
    expect(split.pages.length).toBeGreaterThan(1);
    split.pages.forEach((p, i) => expect(p.poster.texts.map((t) => t.t).join(' ')).toContain(`${i + 1} of ${split.pages.length}`));
  });
});

describe('Story and print from the schedule image model', () => {
  const poster = (format: 'story' | 'print', n: number, owner?: string) =>
    onePoster(buildScheduleImageModel({ festival: base.festival, sets, stages, days, picks: spread(n), dayIndex: 0, format, owner }).poster);

  it('gives the poster every timed pick, not only the rows of the old layout', () => {
    expect(poster('print', 26).setIds.length).toBeGreaterThan(24);
    expect(buildScheduleImageModel({ festival: base.festival, sets, stages, days, picks: spread(26), dayIndex: 0, format: 'story' }).poster.rows).toHaveLength(26);
  });
  it('writes the owner, in ink that reads on the festival colour', () => {
    for (const format of ['story', 'print'] as const) {
      const m = poster(format, 6, 'Maya');
      const owner = m.texts.find((t) => t.t === 'Maya’s picks')!;
      expect(contrastRatio(owner.fill, m.paths[0]!.fill)).toBeGreaterThanOrEqual(4.5);
      expect(poster(format, 6).texts.some((t) => t.t === 'My picks')).toBe(true);
    }
  });
  it('print is dark ink on white paper; the Story keeps the Stage ground', () => {
    const print = poster('print', 6);
    expect(print.ground).toBe('#ffffff');
    // A solid clash tag is a dark bar with white words; every other text is dark.
    const words = print.texts.filter((t) => !t.t.includes('clash') && t.t !== 'Clash');
    expect(words.length).toBeGreaterThan(10);
    for (const t of words) expect(contrastRatio(t.fill, '#ffffff'), t.t).toBeGreaterThanOrEqual(4.5);
    expect(words.some((t) => t.fill === colorsDaylight.text.primary)).toBe(true);
    expect(poster('story', 6).ground).toBe(colors.bg.primary);
  });
});
