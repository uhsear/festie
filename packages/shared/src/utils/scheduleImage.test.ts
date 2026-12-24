import { describe, it, expect } from 'vitest';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import type { FestivalDay, FestivalSet, Priority, Stage } from '../types/domain';
import { contrastRatio } from './lockscreenModel';
import {
  buildScheduleImageModel,
  defaultScheduleImageDay,
  scheduleImageFilename,
  schedulePosterLayout,
  SCHEDULE_IMAGE_LAYOUT,
} from './scheduleImage';
import type { SchedulePosterFormat } from './scheduleImage';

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

describe('buildScheduleImageModel', () => {
  it('keeps 12 rows in story format, all Must picks, in time order', () => {
    const sets: FestivalSet[] = [];
    const picks: Record<string, Priority> = {};
    for (let i = 0; i < 15; i++) {
      const id = `s${i}`;
      sets.push(set(id, `${String(12 + (i % 10)).padStart(2, '0')}:${i < 10 ? '00' : '30'}`));
      picks[id] = i < 4 ? 'must' : i < 9 ? 'want-to-see' : 'maybe';
    }
    const m = buildScheduleImageModel({ festival, sets, stages: [stage('a')], days, picks, dayIndex: 0, format: 'story' });
    expect(m.rows).toHaveLength(12);
    expect(m.hiddenCount).toBe(3);
    for (const id of ['s0', 's1', 's2', 's3']) expect(m.rows.some((r) => r.setId === id)).toBe(true);
    const mins = m.rows.map((r) => r.time);
    expect(mins).toEqual([...mins].sort((a, b) => {
      const f = (t: string) => ((parseInt(t, 10) % 12) + (t.endsWith('PM') ? 12 : 0)) * 60 + parseInt(t.split(':')[1]!, 10);
      return f(a) - f(b);
    }));
    expect(m.footer).toBe('+3 more picks in Festie · festie.us');
  });

  it('sorts 00:30 after 23:00', () => {
    const sets = [set('late', '00:30'), set('early', '23:00')];
    const picks: Record<string, Priority> = { late: 'must', early: 'must' };
    const m = buildScheduleImageModel({ festival, sets, stages: [stage('a')], days, picks, dayIndex: 0, format: 'story' });
    expect(m.rows.map((r) => r.setId)).toEqual(['early', 'late']);
  });

  it('counts TBA picks and builds the footer', () => {
    const sets = [set('t1', ''), set('ok', '20:00')];
    const picks: Record<string, Priority> = { t1: 'must', ok: 'must' };
    const m = buildScheduleImageModel({ festival, sets, stages: [stage('a')], days, picks, dayIndex: 0, format: 'story' });
    expect(m.rows.map((r) => r.setId)).toEqual(['ok']);
    expect(m.tbaCount).toBe(1);
    expect(m.footer).toBe('+1 with no set time yet · festie.us');
  });

  it('uses the spec footer for hidden 3 and TBA 1, and singular for hidden 1', () => {
    const mk = (n: number, tba: number) => {
      const sets: FestivalSet[] = [];
      const picks: Record<string, Priority> = {};
      for (let i = 0; i < n; i++) { sets.push(set(`s${i}`, `1${i % 10}:00`)); picks[`s${i}`] = 'must'; }
      for (let i = 0; i < tba; i++) { sets.push(set(`t${i}`, '')); picks[`t${i}`] = 'must'; }
      return buildScheduleImageModel({ festival, sets, stages: [stage('a')], days, picks, dayIndex: 0, format: 'lockscreen' });
    };
    expect(mk(9 + 3, 1).footer).toBe('+3 more picks in Festie · +1 with no set time yet · festie.us');
    expect(mk(9 + 1, 0).footer).toBe('+1 more pick in Festie · festie.us');
  });

  it('gives null stageColor for a bad colour and day label with date', () => {
    const sets = [set('x', '20:00', 0, 'a'), set('y', '21:00', 0, 'b')];
    const picks: Record<string, Priority> = { x: 'must', y: 'must' };
    const m = buildScheduleImageModel({
      festival, sets, stages: [stage('a', 'red; evil'), stage('b', '#ff3366')], days, picks, dayIndex: 0, format: 'story',
    });
    expect(m.rows[0]!.stageColor).toBeNull();
    expect(m.rows[1]!.stageColor).toBe('#ff3366');
    expect(m.dayLabel).toBe('Saturday · Sep 5');
    expect(SCHEDULE_IMAGE_LAYOUT.lockscreen.maxRows).toBe(9);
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
  it('is A4 portrait at 150 dpi with 24 rows and a -print.png name', () => {
    expect(SCHEDULE_IMAGE_LAYOUT.print).toMatchObject({ width: 1240, height: 1754, maxRows: 24 });
    expect(scheduleImageFilename('EDC Orlando', 'Saturday', 'print')).toBe('festie-edc-orlando-saturday-print.png');
    const sets = Array.from({ length: 30 }, (_, i) => set(`p${i}`, `${String(12 + (i % 12)).padStart(2, '0')}:00`));
    const picks = Object.fromEntries(sets.map((s) => [s.id, 'must' as Priority]));
    const m = buildScheduleImageModel({ festival, sets, stages: [stage('a')], days, picks, dayIndex: 0, format: 'print' });
    expect(m.rows).toHaveLength(24);
    expect(m.hiddenCount).toBe(6);
  });
});

describe('schedulePosterLayout', () => {
  const LONG = 'Skull Machine (Black Tiger Sex Machine x Kai Wachi)';
  const layout = (format: SchedulePosterFormat, names: string[], priority: Priority = 'must', name = 'Test Fest') => {
    const sets = names.map((artist, i) => ({
      ...set(`p${i}`, `${12 + Math.floor(i / 4)}:${String((i % 4) * 15).padStart(2, '0')}`),
      artist,
    }));
    const picks = Object.fromEntries(sets.map((s) => [s.id, priority]));
    return schedulePosterLayout(
      buildScheduleImageModel({ festival: { name }, sets, stages: [stage('a', '#4ADE80')], days, picks, dayIndex: 0, format }),
      format,
    );
  };
  const COUNTS: Array<[SchedulePosterFormat, number]> = [
    ...[1, 7, 8, 12].map((n): [SchedulePosterFormat, number] => ['story', n]),
    ...[1, 7, 8, 12, 14, 15, 24].map((n): [SchedulePosterFormat, number] => ['print', n]),
  ];

  it.each(COUNTS)('%s, %i long names: every name in full, text inside its row, no row on the next one or the footer', (format, n) => {
    const p = layout(format, Array<string>(n).fill(LONG));
    expect(p.rows).toHaveLength(n);
    let bottom = p.cloth.height;
    for (const row of p.rows) {
      expect(row.name.replaceAll('\n', ' ')).toBe(LONG);
      expect(row.top).toBeGreaterThanOrEqual(bottom);
      bottom = row.top + row.height;
      const text = row.name.split('\n').length * row.nameText.line + (row.inline ? 0 : row.detailText.line);
      expect(text).toBeLessThanOrEqual(row.height);
    }
    expect(bottom).toBeLessThanOrEqual(p.height - p.footer.bottom - p.footer.height);
  });

  it('keeps full-size text for the ten-pick day that used to cut four names', () => {
    const names = [
      'Gabss', 'ACRAZE B2B CID', 'Luke Dean B2B George Smeddles (Sunset Set)', 'Alan Walker (Sunset Set)', 'CC Love',
      'Dennis Cruz', 'Ray Volpe', 'Disco Lines', LONG, 'Kaskade',
    ];
    for (const format of ['story', 'print'] as const) {
      const p = layout(format, names);
      expect(p.rows.map((r) => r.name.replaceAll('\n', ' '))).toEqual(names);
      for (const row of p.rows) expect(Math.min(row.nameText.size, row.detailText.size, p.time.size, p.footer.size)).toBeGreaterThanOrEqual(34);
      expect(p.rows[0]!.nameText.size).toBe(46);
      expect(Math.max(...p.rows.map((r) => r.name.split('\n').length))).toBe(2);
    }
  });

  it('draws a day of seven picks or fewer larger, and puts the stage in the name line over fourteen', () => {
    expect(layout('story', Array<string>(7).fill('Gabss')).rows[0]!.nameText.size).toBe(57);
    expect(layout('story', Array<string>(8).fill('Gabss')).rows[0]!.nameText.size).toBe(46);
    expect(layout('print', Array<string>(14).fill('Gabss')).rows[0]!.inline).toBe(false);
    const full = layout('print', Array<string>(24).fill('Gabss')).rows[0]!;
    expect(full).toMatchObject({ inline: true, nameText: { size: 32 }, detailText: { size: 28 } });
  });

  it('prints dark ink on white paper, and keeps the story on the Stage ground', () => {
    const print = layout('print', ['Gabss'], 'want-to-see');
    expect(print).toMatchObject({ ground: '#ffffff', ink: colorsDaylight.text.primary, palette: colorsDaylight });
    expect(print.rows[0]!.priorityColor).toBe(colorsDaylight.priority.want);
    expect(contrastRatio(print.rows[0]!.barColor, '#ffffff')).toBeGreaterThanOrEqual(3);
    const story = layout('story', ['Gabss'], 'maybe');
    expect(story).toMatchObject({ ground: colors.bg.primary, ink: colors.text.primary, rule: null });
    expect(story.rows[0]!.priorityColor).toBe(colors.priority.maybe);
  });

  it('puts the day and the festival on the cloth, in ink that reads on it', () => {
    const m = buildScheduleImageModel({ festival, sets: [], stages: [], days, picks: {}, dayIndex: 0, format: 'story' });
    expect([m.title, m.subtitle]).toEqual(['Saturday', 'Test Fest · Sep 5']);
    for (const name of ['Test Fest', 'EDC Orlando 2026', 'Moonlit Orchard Music & Arts Festival', 'Bonnaroo']) {
      const p = layout('story', ['Gabss'], 'must', name);
      expect(contrastRatio(p.cloth.ink, p.cloth.color)).toBeGreaterThanOrEqual(4.5);
      expect(p.title.size).toBe(100);
      expect(p.subtitle.size).toBe(name.length > 26 ? 34 : 42);
    }
  });

  it('keeps one row height for one-line names when a long stage name still fits its line', () => {
    const stages = [stage('a'), { ...stage('b'), name: 'The Neon Garden Pavilion' }];
    const sets = Array.from({ length: 12 }, (_, i) => set(`p${i}`, `${12 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`, 0, i % 2 ? 'a' : 'b'));
    const picks = Object.fromEntries(sets.map((s) => [s.id, 'maybe' as Priority]));
    const m = buildScheduleImageModel({ festival, sets, stages, days, picks, dayIndex: 0, format: 'story' });
    expect(new Set(schedulePosterLayout(m, 'story').rows.map((r) => r.height)).size).toBe(1);
  });

  it('draws an empty day without rows', () => {
    expect(layout('story', []).rows).toEqual([]);
  });
});
