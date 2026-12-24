import { describe, expect, it } from 'vitest';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { EDC_SETS, EDC_STAGES } from './lockscreen.fixture';
import { toHex } from './contrast';
import { LOCKSCREEN_PRESETS, type LockscreenInput, type LockscreenMode } from './lockscreen';
import { buildLockscreenModel, contrastRatio } from './lockscreenModel';
import { clockCloth, mixHex } from './lockscreenPoster';

const stages: Stage[] = EDC_STAGES.map(([id, name, color]) => ({ id, name, color, festivalId: 'f', createdAt: '', updatedAt: '' }));
const sets: FestivalSet[] = EDC_SETS.map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
}));
const days: FestivalDay[] = ['Friday', 'Saturday', 'Sunday'].map((label, i) => ({
  id: `d${i}`, festivalId: 'f', date: `2026-11-0${6 + i}`, label, dayIndex: i, createdAt: '', updatedAt: '',
}));
const cycle: Priority[] = ['must', 'want-to-see', 'maybe'];
const picks = Object.fromEntries(sets.filter((s) => s.dayIndex === 0).slice(0, 12).map((s, i) => [s.id, cycle[i % 3]!]));
const base: LockscreenInput = {
  festival: { name: 'EDC Orlando 2026', b2bSeparator: 'B2B' },
  sets, stages, days, picks, dayIndex: 0, mode: 'picks', theme: 'dark', style: 'poster',
  width: 1179, height: 2556, savedAt: new Date(2026, 10, 3, 14, 41),
};
const MODES: LockscreenMode[] = ['picks', 'full', 'stages', 'crew'];

describe('poster style', () => {
  it('standard style has no flag', () => {
    const m = buildLockscreenModel({ ...base, style: undefined });
    expect(m.style).toBe('standard');
    expect(m.poster).toBeNull();
  });

  for (const theme of ['dark', 'light'] as const) {
    for (const mode of MODES) {
      it(`${mode}/${theme}: the cloth holds the clock, and the schedule keeps clear of it and of the bottom safe zone, for every clock and phone size`, () => {
        for (const clock of ['normal', 'big', 'widgets'] as const) {
          for (const { width, height } of LOCKSCREEN_PRESETS) {
            const m = buildLockscreenModel({ ...base, mode, theme, clock, width, height });
            expect(m.pages.length).toBeGreaterThan(0);
            const points = [...m.poster!.path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((p) => [Number(p[1]), Number(p[2])].map((v) => (v * 100) / width) as [number, number]);
            // Right of the leaning pole there is only cloth.
            const cloth = points.filter(([x]) => x > 25).map(([, y]) => y);
            expect(Math.max(...points.map(([x]) => x))).toBeGreaterThanOrEqual(100);
            expect(Math.min(...cloth)).toBeLessThan(15);
            expect(Math.max(...cloth)).toBeGreaterThan(m.contentTopU - 15);
            expect(Math.max(...cloth)).toBeLessThan(m.contentTopU - 2);
            // The foot stands above the day name; in the light theme it ends under the white sheet.
            const foot = Math.max(...points.map(([, y]) => y));
            if (theme === 'dark') expect(foot).toBeLessThan(m.contentTopU - 2);
            else expect(foot).toBeGreaterThan(m.background.sheet!.topU + m.background.sheet!.radiusU);
            for (const { body } of m.pages) {
              const last = body.kind === 'list' ? body.rows.at(-1)!.y + body.rows.at(-1)!.height : body.legendY;
              expect(last).toBeLessThanOrEqual(m.contentEndU + 3.3);
            }
          }
        }
      });
    }
  }

  it('shows the festival hue once: the flag replaces the band', () => {
    expect(buildLockscreenModel(base).background.band).toBeNull();
    expect(buildLockscreenModel({ ...base, style: 'standard' }).background.band).not.toBeNull();
  });

  it('a white clock reads at 4.5:1 on the cloth, and the cloth at 3:1 on the ground, for every hue', () => {
    for (let hue = 0; hue < 360; hue++) {
      const channel = (n: number) => {
        const k = (n + hue / 30) % 12;
        return Math.round(255 * (0.6 - 0.34 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
      };
      const cloth = clockCloth(toHex(channel(0), channel(8), channel(4)));
      expect(contrastRatio('#ffffff', cloth)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(cloth, '#0a0a0a')).toBeGreaterThanOrEqual(3);
    }
  });

  it('wraps on whole words in every list row', () => {
    const m = buildLockscreenModel({ ...base, picks: Object.fromEntries(sets.filter((s) => s.dayIndex === 0).slice(0, 30).map((s) => [s.id, 'must' as Priority])) });
    for (const p of m.pages) {
      if (p.body.kind !== 'list') continue;
      for (const row of p.body.rows) {
        const words = new Set(row.artist.split(/\s+/));
        for (const line of row.artistLines) for (const w of line.split(' ')) expect(words.has(w) || w.endsWith('…')).toBe(true);
      }
    }
  });

  it('mixes two colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
