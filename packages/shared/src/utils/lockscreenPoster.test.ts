import { describe, expect, it } from 'vitest';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { clockHead } from '../brand/clothStrips';
import { colors } from '../tokens/colors';
import { posterBand } from './festivalTint';
import { EDC_SETS, EDC_STAGES } from './lockscreen.fixture';
import { LOCKSCREEN_PRESETS, type LockscreenInput, type LockscreenMode } from './lockscreen';
import { buildLockscreenPictures } from './lockscreenModel';
import { mixHex } from './lockscreenPoster';
import { colourUnder } from './posterChecks.fixture';

const stages: Stage[] = EDC_STAGES.map(([id, name, color]) => ({ id, name, color, festivalId: 'f', createdAt: '', updatedAt: '' }));
const sets: FestivalSet[] = EDC_SETS.map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
}));
const days: FestivalDay[] = ['Friday', 'Saturday', 'Sunday'].map((label, i) => ({
  id: `d${i}`, festivalId: 'f', date: `2026-11-0${6 + i}`, label, dayIndex: i, createdAt: '', updatedAt: '',
}));
const cycle: Priority[] = ['must', 'want-to-see', 'maybe'];
const friday = sets.filter((s) => s.dayIndex === 0);
const picks = Object.fromEntries(friday.slice(0, 12).map((s, i) => [s.id, cycle[i % 3]!]));
const base: LockscreenInput = {
  festival: { name: 'EDC Orlando 2026', b2bSeparator: 'B2B' },
  sets, stages, days, picks, dayIndex: 0, mode: 'picks', theme: 'dark',
  width: 1179, height: 2556, savedAt: new Date(2026, 10, 3, 14, 41),
};
const MODES: LockscreenMode[] = ['picks', 'full', 'stages', 'crew'];
const HEAD = clockHead(posterBand('EDC Orlando 2026').hue);

describe('the flag of a lock screen', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const mode of MODES) {
      it(`${mode}/${theme}: the head strip holds the clock, and the schedule keeps clear of it and of the bottom safe zone, for every clock and phone size`, { timeout: 60_000 }, () => {
        for (const [clock, top] of [['normal', 0.38], ['big', 0.45], ['widgets', 0.5]] as const) {
          for (const { width, height } of LOCKSCREEN_PRESETS) {
            const m = buildLockscreenPictures({ ...base, mode, theme, clock, width, height });
            const H = (height / width) * 100;
            expect(m.pages.length).toBeGreaterThan(0);
            for (const { poster, grid } of m.pages) {
              const under = colourUnder(poster);
              // One cloth from below the status bar to the day name, and out of the right edge.
              for (const x of [25, 50, 75, 99]) {
                for (let y = 24; y < top * H; y += 4) expect(under([x, y]), `${clock} ${width} at ${x}, ${y}`).toBe(HEAD);
                expect(under([x, 8]), `${clock} ${width} above the flag`).toBe(colors.bg.primary);
              }
              const rows = poster.texts.filter((t) => !t.t.startsWith('Saved'));
              for (const t of rows) {
                expect(t.base - t.s).toBeGreaterThan(top * H - 3);
                expect(t.base).toBeLessThanOrEqual(0.884 * H);
              }
              if (grid) expect(grid.legendY).toBeLessThanOrEqual(0.885 * H);
            }
          }
        }
      });
    }
  }

  it('shows the festival hue once: only the head strip and the pole have it', () => {
    const { poster } = buildLockscreenPictures(base).pages[0]!;
    expect(poster.paths.filter((p) => p.fill === HEAD)).toHaveLength(2);
  });

  it('wraps on whole words in every row', () => {
    const list = friday.slice(0, 30);
    const m = buildLockscreenPictures({ ...base, picks: Object.fromEntries(list.map((s) => [s.id, 'must' as Priority])) });
    const words = new Set(list.flatMap((s) => s.artist!.normalize('NFC').split(/\s+/)));
    const drawn = m.pages.flatMap((p) => p.poster.texts.filter((t) => t.face === 'must'));
    expect(drawn.length).toBeGreaterThanOrEqual(30);
    for (const line of drawn) for (const w of line.t.split(' ')) expect(words.has(w), w).toBe(true);
  });

  it('mixes two colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
