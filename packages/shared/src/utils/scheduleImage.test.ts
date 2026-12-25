import { describe, it, expect } from 'vitest';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { contrastRatio } from './lockscreenModel';
import { onePoster, type PosterModel } from './dayPoster';
import { colourUnder, posterFaults } from './posterChecks.fixture';
import {
  buildScheduleImageModel,
  defaultScheduleImageDay,
  scheduleImageFilename,
  SCHEDULE_IMAGE_LAYOUT,
} from './scheduleImage';

const stage = (id: string, color?: string): Stage => ({
  id, name: `Stage ${id}`, color, festivalId: 'f', createdAt: '', updatedAt: '',
});
const set = (id: string, startTime: string, dayIndex = 0, stageId = 'a'): FestivalSet => ({
  id, festivalId: 'f', stageId, startTime, endTime: startTime ? '23:59' : '', artist: `Artist ${id}`, dayIndex,
  createdAt: '', updatedAt: '',
});
const days: FestivalDay[] = [
  { id: 'd0', festivalId: 'f', date: '2026-09-05', label: 'Saturday', createdAt: '', updatedAt: '' },
  { id: 'd1', festivalId: 'f', date: '2026-09-06', label: 'Sunday', createdAt: '', updatedAt: '' },
];
const festival = { name: 'Test Fest' };
type Args = Parameters<typeof buildScheduleImageModel>[0];
const drawn = (over: Pick<Args, 'sets' | 'picks' | 'format'> & Partial<Args>): PosterModel =>
  onePoster(buildScheduleImageModel({ festival, stages: [stage('a')], days, dayIndex: 0, ...over }).poster);
const textsOf = (m: PosterModel) => m.texts.map((t) => t.t);
const namesOf = (m: PosterModel) => m.texts.filter((t) => ['must', 'want', 'maybe'].includes(t.face));

describe('buildScheduleImageModel', () => {
  it('keeps 12 rows or more in story format, all Must picks, in time order, and counts the rest', () => {
    const sets: FestivalSet[] = [];
    const picks: Record<string, Priority> = {};
    for (let i = 0; i < 30; i++) {
      const id = `s${i}`;
      sets.push({ ...set(id, `${String(12 + (i % 10)).padStart(2, '0')}:${i < 10 ? '00' : i < 20 ? '20' : '40'}`), endTime: '' });
      picks[id] = i < 4 ? 'must' : i < 9 ? 'want-to-see' : 'maybe';
    }
    const m = drawn({ sets, picks, format: 'story' });
    expect(m.over).toBe(false);
    expect(m.setIds.length).toBeGreaterThanOrEqual(12);
    expect(m.setIds.length).toBeLessThan(30);
    // All Must and Want stay; only Maybe picks are dropped.
    for (let i = 0; i < 9; i++) expect(m.setIds).toContain(`s${i}`);
    const starts = m.setIds.map((id) => sets.find((s) => s.id === id)!.startTime);
    expect(starts).toEqual([...starts].sort());
    expect(textsOf(m)).toContain(`+${30 - m.setIds.length} more picks in Festie`);
  });

  it('sorts 00:30 after 23:00', () => {
    const sets = [set('late', '00:30'), set('early', '23:00')];
    const picks: Record<string, Priority> = { late: 'must', early: 'must' };
    for (const format of ['story', 'print'] as const) expect(drawn({ sets, picks, format }).setIds).toEqual(['early', 'late']);
  });

  it('counts TBA picks under the rows, and still says where the picture comes from', () => {
    const sets = [set('t1', ''), set('ok', '20:00')];
    const m = drawn({ sets, picks: { t1: 'must', ok: 'must' }, format: 'story' });
    expect(m.setIds).toEqual(['ok']);
    expect(textsOf(m)).toEqual(expect.arrayContaining(['+1 pick has no set time yet', 'festie.us']));
  });

  it('counts hidden picks and picks without a time exactly, with a singular for one', { timeout: 60_000 }, () => {
    const mk = (n: number, tba: number) => {
      const timed = Array.from({ length: n }, (_, i) => set(`s${i}`, `${10 + Math.floor(i / 4)}:${String((i % 4) * 15).padStart(2, '0')}`));
      const sets = [...timed, ...Array.from({ length: tba }, (_, i) => set(`t${i}`, ''))];
      const m = drawn({ sets, picks: Object.fromEntries(sets.map((s) => [s.id, 'must' as Priority])), format: 'print' });
      return { hidden: n - m.setIds.length, said: textsOf(m).join(' · ') };
    };
    const seen = new Set<number>();
    for (let n = 22; n <= 34; n++) {
      const { hidden, said } = mk(n, 1);
      seen.add(Math.min(hidden, 2));
      if (hidden) expect(said).toContain(`+${hidden} more ${hidden === 1 ? 'pick' : 'picks'} in Festie · +1 pick has no set time yet`);
      else expect(said).not.toContain('more pick');
    }
    expect(seen).toEqual(new Set([0, 1, 2]));
  });

  it('draws no text of a stage colour, good or bad, and gives the day label with its date', () => {
    const sets = [set('x', '20:00', 0, 'a'), set('y', '21:00', 0, 'b')];
    const args = {
      festival, sets, stages: [stage('a', 'red; evil'), stage('b', '#ff3366')], days, dayIndex: 0, format: 'story' as const,
      picks: { x: 'must', y: 'must' } as Record<string, Priority>,
    };
    const model = buildScheduleImageModel(args);
    expect(model.dayLabel).toBe('Saturday · Sep 5');
    const m = onePoster(model.poster);
    expect(JSON.stringify(m)).not.toMatch(/evil|ff3366/i);
    for (const fill of [m.ground, ...m.paths.map((p) => p.fill), ...m.texts.map((t) => t.fill)]) expect(fill).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe('defaultScheduleImageDay', () => {
  const sets = [set('a', '20:00', 0), set('b', '20:00', 1), set('c', '', 2)];
  it('returns the selected day when it has timed picks', () => {
    expect(defaultScheduleImageDay({ sets, picks: { a: 'must', b: 'must' }, selectedDay: 1 })).toBe(1);
  });
  it('returns the first day with timed picks otherwise', () => {
    expect(defaultScheduleImageDay({ sets, picks: { b: 'must', c: 'must' }, selectedDay: 2 })).toBe(1);
  });
  it('returns null when no day has a timed pick', () => {
    expect(defaultScheduleImageDay({ sets, picks: { c: 'must' }, selectedDay: 0 })).toBeNull();
    expect(defaultScheduleImageDay({ sets, picks: undefined, selectedDay: 0 })).toBeNull();
  });

  describe('with nowMs', () => {
    const tz = 'America/New_York';
    const at = (iso: string) => Date.parse(iso);
    const night = (id: string, start: string, end: string, dayIndex: number): FestivalSet => ({
      ...set(id, start, dayIndex),
      endTime: end,
    });
    // Saturday night runs past midnight; 03:00 Sunday local is 07:00Z.
    const threeAm = at('2026-09-06T07:00:00Z');

    it('keeps a night with a pick still running at 03:00', () => {
      const s = [night('a', '23:00', '02:00', 0), night('b', '01:00', '05:00', 0), night('c', '20:00', '23:00', 1)];
      const args = { sets: s, picks: { a: 'must', b: 'must', c: 'must' } as Record<string, Priority>, days, timeZone: tz };
      expect(defaultScheduleImageDay({ ...args, selectedDay: 0, nowMs: threeAm })).toBe(0);
    });
    it('moves to the next day with picks once every pick has ended', () => {
      const s = [night('a', '23:00', '02:00', 0), night('c', '20:00', '23:00', 1)];
      const args = { sets: s, picks: { a: 'must', c: 'must' } as Record<string, Priority>, days, timeZone: tz };
      expect(defaultScheduleImageDay({ ...args, selectedDay: 0, nowMs: threeAm })).toBe(1);
    });
    it('stays on the selected day when no later day has picks left', () => {
      const s = [night('a', '23:00', '02:00', 0)];
      const args = { sets: s, picks: { a: 'must' } as Record<string, Priority>, days, timeZone: tz };
      expect(defaultScheduleImageDay({ ...args, selectedDay: 0, nowMs: threeAm })).toBe(0);
    });
    it('opens a selected day without picks on the next day that is not over, else on the first day', () => {
      const three = [...days, { ...days[0]!, id: 'd2', date: '2026-09-07', label: 'Monday' }];
      const s = [0, 1, 2].map((d) => night(`s${d}`, '20:00', '23:00', d));
      const open = (picked: number[], selectedDay: number, nowMs: number) =>
        defaultScheduleImageDay({ sets: s, picks: Object.fromEntries(picked.map((d) => [`s${d}`, 'must'])), days: three, timeZone: tz, selectedDay, nowMs });
      const sundayNoon = at('2026-09-06T16:40:00Z');
      expect(open([0, 2], 1, sundayNoon)).toBe(2);
      // Before the festival too, and no day that is over while another one is still to come.
      expect(open([0, 2], 1, at('2026-09-01T16:00:00Z'))).toBe(2);
      expect(open([0, 1], 2, sundayNoon)).toBe(1);
      expect(open([0, 1], 2, at('2026-09-20T16:00:00Z'))).toBe(0);
      expect(open([], 1, sundayNoon)).toBeNull();
    });
    it('ignores the rule in full-lineup mode', () => {
      const s = [night('a', '23:00', '02:00', 0), night('c', '20:00', '23:00', 1)];
      expect(
        defaultScheduleImageDay({ sets: s, picks: {}, days, timeZone: tz, selectedDay: 0, nowMs: threeAm, mode: 'full' }),
      ).toBe(0);
    });
  });
});

describe('scheduleImageFilename', () => {
  it('slugs festival and day', () => {
    expect(scheduleImageFilename('EDC Orlando', 'Saturday', 'lockscreen')).toBe('festie-edc-orlando-saturday-lockscreen.png');
    expect(scheduleImageFilename('A'.repeat(60), 'Day 1 · Sep 5', 'story')).toBe(`festie-${'a'.repeat(40)}-day-1-sep-5-story.png`);
  });
});

describe('print format', () => {
  it('is A4 portrait at 150 dpi with room for 24 rows and a -print.png name', () => {
    expect(SCHEDULE_IMAGE_LAYOUT.print).toEqual({ width: 1240, height: 1754 });
    expect(scheduleImageFilename('EDC Orlando', 'Saturday', 'print')).toBe('festie-edc-orlando-saturday-print.png');
    const sets = Array.from({ length: 40 }, (_, i) => ({ ...set(`p${i}`, `${12 + Math.floor(i / 4)}:${String((i % 4) * 15).padStart(2, '0')}`), endTime: '' }));
    const picks = Object.fromEntries(sets.map((s) => [s.id, 'must' as Priority]));
    expect(drawn({ sets: sets.slice(0, 24), picks, format: 'print' }).setIds).toHaveLength(24);
    const m = drawn({ sets, picks, format: 'print' });
    expect(m.setIds.length).toBeGreaterThanOrEqual(24);
    expect(textsOf(m)).toContain(`+${40 - m.setIds.length} more picks in Festie`);
  });
});

describe('the drawn picture', () => {
  const LONG = 'Skull Machine (Black Tiger Sex Machine x Kai Wachi)';
  type Format = 'story' | 'print';
  const SMALLEST = { story: 3.15, print: 2.3 };
  const layout = (format: Format, names: string[], priority: Priority = 'must', name = 'Test Fest') => {
    const sets = names.map((artist, i) => ({
      ...set(`p${i}`, `${12 + Math.floor(i / 4)}:${String((i % 4) * 15).padStart(2, '0')}`),
      artist, endTime: '',
    }));
    const picks = Object.fromEntries(sets.map((s) => [s.id, priority]));
    return drawn({ festival: { name }, sets, stages: [stage('a', '#4ADE80')], picks, format });
  };
  const px = (p: PosterModel, t: { s: number }) => (t.s * p.width) / 100;
  const COUNTS: Array<[Format, number]> = [
    ...[1, 7, 8, 12].map((n): [Format, number] => ['story', n]),
    ...[1, 7, 8, 12, 14, 15, 24].map((n): [Format, number] => ['print', n]),
  ];

  it.each(COUNTS)('%s, %i long names: every name in full, nothing on another row, on the page edge or on the Festie name', (format, n) => {
    const p = layout(format, Array<string>(n).fill(LONG));
    expect(p.setIds).toHaveLength(n);
    expect(namesOf(p).map((t) => t.t).join(' ')).toBe(Array<string>(n).fill(LONG).join(' '));
    expect(textsOf(p).filter((t) => t.includes('in Festie'))).toEqual([]);
    // Text and icons as boxes: none collides with another one, with the Festie name or with an edge.
    // 24 names of this length need smaller type: 2u is 12 pt on A4.
    expect(posterFaults(p, n === 24 ? 2 : SMALLEST[format])).toEqual([]);
  });

  it('a print page draws 24 long names also with long stage names, clashes, a late night and every rating', () => {
    const time = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    const cycle: Priority[] = ['must', 'want-to-see', 'maybe'];
    for (const artist of [LONG, 'Eli & Fur B2B Matthias Tanzmann B2B Chris Stussy']) {
      for (const length of [30, 60]) {
        const sets = Array.from({ length: 30 }, (_, i) => ({ ...set(`p${i}`, time(780 + i * 25)), artist, endTime: time(780 + i * 25 + length) }));
        const picks = Object.fromEntries(sets.map((s, i) => [s.id, cycle[i % 3]!]));
        const page = (n: number) => drawn({ sets: sets.slice(0, n), stages: [{ ...stage('a'), name: 'Circuit Grounds' }], picks, format: 'print' });
        const full = page(24);
        expect(full.setIds, `${artist} ${length}`).toHaveLength(24);
        // No text is smaller than the 20 px of before.
        expect(posterFaults(full, 1.6)).toEqual([]);
        const more = page(30);
        expect(more.setIds).toHaveLength(24);
        expect(textsOf(more)).toContain('+6 more picks in Festie');
      }
    }
  });

  it('keeps full-size text for the ten-pick day that used to cut four names', () => {
    const names = [
      'Gabss', 'ACRAZE B2B CID', 'Luke Dean B2B George Smeddles (Sunset Set)', 'Alan Walker (Sunset Set)', 'CC Love',
      'Dennis Cruz', 'Ray Volpe', 'Disco Lines', LONG, 'Kaskade',
    ];
    for (const format of ['story', 'print'] as const) {
      const p = layout(format, names);
      expect(namesOf(p).map((t) => t.t).join(' ')).toBe(names.join(' '));
      // 34 px on a Story; 28.5 px on paper is 13.7 pt. The first name keeps the 46 px of before.
      expect(Math.min(...p.texts.map((t) => px(p, t)))).toBeGreaterThanOrEqual(format === 'story' ? 34 : 28.5);
      expect(px(p, namesOf(p)[0]!)).toBeGreaterThanOrEqual(46);
      const lines = namesOf(p).map((t) => t.t);
      for (const name of names) {
        let count = 0;
        for (let said = ''; said !== name; count++) said = [said, lines.shift()].filter(Boolean).join(' ');
        expect(count, name).toBeLessThanOrEqual(2);
      }
    }
  });

  it('draws a day of seven picks larger than eight, and puts the stage in the name line of a full page', () => {
    const day = (format: Format, n: number) => layout(format, Array<string>(n).fill('Gabss'));
    const size = (p: PosterModel) => px(p, namesOf(p)[0]!);
    // Never smaller than the 57, 46 and 32 px of before.
    expect(size(day('story', 7))).toBeGreaterThan(size(day('story', 8)));
    expect(size(day('story', 7))).toBeGreaterThanOrEqual(57);
    expect(size(day('story', 8))).toBeGreaterThanOrEqual(46);
    expect(size(day('print', 24))).toBeGreaterThanOrEqual(32);
    expect(Math.min(...day('print', 24).texts.map((t) => px(day('print', 24), t)))).toBeGreaterThanOrEqual(28);
    /** True when each stage stands on the line of its name. */
    const inline = (p: PosterModel) => {
      const stagesAt = p.texts.filter((t) => t.t === 'Stage a').map((t) => t.base);
      expect(stagesAt).toHaveLength(p.setIds.length);
      return stagesAt.every((base, i) => Math.abs(base - namesOf(p)[i]!.base) < 1e-6);
    };
    expect([12, 15, 24].map((n) => inline(day('print', n)))).toEqual([false, true, true]);
  });

  it('prints dark ink on white paper, and keeps the story on the Stage ground', () => {
    const print = layout('print', ['Gabss'], 'want-to-see');
    expect(print.ground).toBe('#ffffff');
    const [name] = namesOf(print);
    expect(name!.fill).toBe(colorsDaylight.text.primary);
    expect(contrastRatio(name!.fill, colourUnder(print)([name!.x, name!.base]))).toBeGreaterThanOrEqual(4.5);
    expect(print.icons).toMatchObject([{ icon: 'want', color: colorsDaylight.text.primary }]);
    const story = layout('story', ['Gabss'], 'maybe');
    expect(story.ground).toBe(colors.bg.primary);
    expect(namesOf(story)[0]!.fill).toBe('#ffffff');
    expect(story.icons).toMatchObject([{ icon: 'maybe', color: '#ffffff' }]);
  });

  it('puts the day and the festival on the cloth, in ink that reads on it', () => {
    for (const name of ['Test Fest', 'EDC Orlando 2026', 'Moonlit Orchard Music & Arts Festival', 'Bonnaroo']) {
      const p = layout('story', ['Gabss'], 'must', name);
      const under = colourUnder(p);
      const [day] = p.texts.filter((t) => t.t === 'Saturday');
      expect(day!.s).toBeGreaterThanOrEqual(100 / 10.8);
      const head = p.texts.filter((t) => t.base <= day!.base + 14 && t.face !== 'time' && !namesOf(p).includes(t));
      expect(head.map((t) => t.t).join(' ')).toContain(name);
      expect(head.map((t) => t.t).join(' ')).toContain('Sep 5');
      for (const t of head) {
        const cloth = under([t.x, t.base]);
        expect(cloth, t.t).toBe(p.paths[0]!.fill);
        expect(contrastRatio(t.fill, cloth), t.t).toBeGreaterThanOrEqual(4.5);
        expect(t.s, t.t).toBeGreaterThanOrEqual(3.15);
      }
    }
  });

  it('keeps one row height for one-line names when a long stage name still fits its line', () => {
    const stages = [stage('a'), { ...stage('b'), name: 'The Neon Garden Pavilion' }];
    const sets = Array.from({ length: 6 }, (_, i) => ({ ...set(`p${i}`, `${12 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`, 0, i % 2 ? 'a' : 'b'), endTime: '' }));
    const picks = Object.fromEntries(sets.map((s) => [s.id, 'maybe' as Priority]));
    const p = drawn({ sets, stages, picks, format: 'print' });
    expect(textsOf(p)).toContain('The Neon Garden Pavilion');
    const at = namesOf(p).map((t) => t.base);
    expect(at).toHaveLength(6);
    // The same distance from row to row, inside one strip.
    expect(new Set(at.slice(1).map((y, i) => (y - at[i]!).toFixed(3))).size).toBe(1);
  });

  it('draws an empty day without rows', () => {
    const p = layout('story', []);
    expect([p.setIds, namesOf(p), p.icons]).toEqual([[], [], []]);
  });
});
