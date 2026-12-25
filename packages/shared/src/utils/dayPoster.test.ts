import { describe, expect, it } from 'vitest';
import { colors } from '../tokens/colors';
import { colorsDaylight } from '../tokens/colorsDaylight';
import type { FestivalSet, Priority, Stage } from '../types/domain';
import { dayPosterInput, lockscreenPosters, onePoster, type PosterFormat, type PosterInput, type PosterModel } from './dayPoster';
import { EDC_SETS, EDC_STAGES } from './lockscreen.fixture';
import { clockHead, foldColours, paleFolds } from '../brand/clothStrips';
import { posterBand } from './festivalTint';
import { posterFaults, tagBars } from './posterChecks.fixture';
import { POSTER_FACES } from './posterType';

const stages: Stage[] = EDC_STAGES.map(([id, name, color]) => ({ id, name, color, festivalId: 'f', createdAt: '', updatedAt: '' }));
const friday: FestivalSet[] = EDC_SETS.filter((s) => s[5] === 0).map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
}));
const set = (id: string, startTime: string, endTime: string, over: Partial<FestivalSet> = {}): FestivalSet => ({
  ...friday[0]!, id, artist: `Artist ${id}`, startTime, endTime, ...over,
});
const LONG = [
  'Skull Machine (Black Tiger Sex Machine x Kai Wachi)', 'Eli & Fur B2B Matthias Tanzmann B2B Chris Stussy',
  'Sam Feldt & The Heartfeldt Foundation Live', '¥ØU$UK€ ¥UK1MAT$U', 'Supercalifragilistic', 'A',
];
const CYCLE: Priority[] = ['must', 'want-to-see', 'maybe'];
const SIZE: Record<PosterFormat, [number, number]> = { lockscreen: [1179, 2556], story: [1080, 1920], print: [1240, 1754] };
const SMALLEST: Record<PosterFormat, number> = { lockscreen: 3.15, story: 3.15, print: 2.3 };

type Args = Parameters<typeof dayPosterInput>[0];
function inputOf(format: PosterFormat, sets: FestivalSet[], over: Partial<Args> = {}): PosterInput {
  return dayPosterInput({
    format, sets, stages, width: SIZE[format][0], height: SIZE[format][1],
    festival: { name: 'EDC Orlando 2027', b2bSeparator: 'B2B' },
    day: { date: '2027-11-06', label: 'Saturday' }, dayIndex: 0, owner: 'Maya', saved: 'Saved Nov 6, 12:40 PM',
    picks: Object.fromEntries(sets.map((s, i) => [s.id, CYCLE[i % 3]!])),
    ...over,
  });
}
const draw = (input: PosterInput): PosterModel[] => (input.format === 'lockscreen' ? lockscreenPosters(input) : [onePoster(input)]);
const texts = (models: PosterModel[]) => models.flatMap((m) => m.texts.map((t) => t.t));
const spread = (n: number) => Array.from({ length: n }, (_, i) => friday[Math.floor((i * friday.length) / n)]!);

const VARIANTS: Record<string, (n: number) => FestivalSet[]> = {
  'real names': spread,
  'long names': (n) => spread(n).map((s, i) => ({ ...s, artist: LONG[i % LONG.length]! })),
  'no stage and no end': (n) => spread(n).map((s) => ({ ...s, stageId: 'none', endTime: '' })),
};

describe('every picture is whole', () => {
  for (const format of ['lockscreen', 'story', 'print'] as const) {
    for (const [variant, make] of Object.entries(VARIANTS)) {
      it(`${format}, 1 to 24 sets, ${variant}: nothing too small, off the page or colliding, and every name in full`, { timeout: 30_000 }, () => {
        for (let n = 1; n <= 24; n += format === 'print' || n < 12 ? 1 : 4) {
          const sets = make(n);
          const theme = n % 2 ? 'dark' : 'light';
          const top = [0.38, 0.45, 0.5][n % 3];
          const models = draw(inputOf(format, sets, { theme, top, untimed: n % 4 ? 0 : 2 }));
          for (const m of models) {
            expect(m.over, `${n} sets`).toBe(false);
            // A print page draws all 24 sets. From 19 long names on, that takes type of 2u: 12 pt on A4.
            const small = format === 'print' && variant === 'long names' && n > 18;
            expect(posterFaults(m, small ? 2 : SMALLEST[format]), `${n} sets`).toEqual([]);
          }
          const drawn = models.flatMap((m) => m.setIds);
          // The lines of a name follow each other, so joining them gives the name back.
          const said = texts(models).join(' ');
          for (const s of sets) if (drawn.includes(s.id)) expect(said).toContain(s.artist!.normalize('NFC'));
          const hidden = n - drawn.length;
          if (format !== 'story') expect(hidden).toBe(0);
          if (hidden) expect(said).toContain(`+${hidden} more ${hidden === 1 ? 'pick' : 'picks'} in Festie`);
          else expect(said).not.toContain('in Festie');
          if (n % 4 === 0) expect(said).toContain('+2 picks have no set time yet');
        }
      });
    }
  }

  it('a long clash with a set that is not the row above stays inside the margins, at large type too', () => {
    const FOUR: [string, string, string][] = [
      ['Steve Aoki', '18:00', '19:30'], ['Alison Wonderland', '22:15', '01:15'], ['Kaskade', '23:15', '00:30'], ['Mau P', '23:15', '00:45'],
    ];
    const four = FOUR.map(([artist, start, end], i) => set(`s${i}`, start, end, { artist }));
    // Three sets stand at larger type than four, so the words have less room still.
    const last = (start: string) => [set('a', start, '23:30'), set('b', '22:10', '22:20'), set('c', '22:20', '23:50')];
    for (const format of ['lockscreen', 'story', 'print'] as const) {
      for (const top of format === 'lockscreen' ? [0.38, 0.45, 0.5] : [undefined]) {
        for (const sets of [four, last('20:00'), last('22:00')]) {
          const models = draw(inputOf(format, sets, { top }));
          for (const m of models) expect(posterFaults(m, SMALLEST[format]), `${format} ${top}`).toEqual([]);
          const words = texts(models).filter((t) => /clash/i.test(t));
          const partner = sets === four ? '10:15 PM' : sets[0]!.startTime === '20:00' ? '8:00 PM' : '10:00 PM';
          expect(words.at(-1), `${format} ${top}`).toMatch(new RegExp(`^(\\d.* clash|Clash) with ${partner}$`));
        }
      }
    }
    // Where the line has room, the words keep the minutes.
    expect(texts(draw(inputOf('print', four)))).toContain('1 h 30 min clash with 10:15 PM');
    expect(texts(draw(inputOf('story', four)))).toContain('Clash with 10:15 PM');
  });
  it('a long name gets smaller before it takes a third line', () => {
    const sets = ['20:00', '21:30', '23:00'].map((start, i) => set(`s${i}`, start, `${start.slice(0, 2)}:55`, { artist: LONG[1]! }));
    for (const n of [2, 3]) {
      const [m] = draw(inputOf('lockscreen', sets.slice(0, n)));
      expect(m!.setIds).toHaveLength(n);
      expect(m!.texts.filter((t) => ['must', 'want', 'maybe'].includes(t.face)), `${n} sets`).toHaveLength(2 * n);
    }
  });
  it('a long name on a full Story shrinks to the smallest text size and no further', () => {
    const DAY: [string, string, string, string, Priority][] = [
      ['Landis', 'stereo-bloom', '15:00', '17:45', 'must'], ['Twinsick', 'circuit-grounds', '14:00', '16:45', 'maybe'],
      ['Luke Dean B2B George Smeddles (Sunset Set)', 'stereo-bloom', '14:30', '16:15', 'must'],
      ['Adventure Club (Sunset Set)', 'circuit-grounds', '13:45', '16:00', 'want-to-see'], ['Subsonic', 'bacardi', '14:45', '16:45', 'must'],
      ['Kaskade', 'bacardi', '22:15', '23:00', 'maybe'], ['Know Good', 'circuit-grounds', '22:15', '23:45', 'must'],
      ['Seeing Double', 'kinetic-field', '19:15', '20:00', 'want-to-see'], ['Discip', 'circuit-grounds', '19:45', '21:15', 'must'],
    ];
    const sets = DAY.map(([artist, stageId, start, end], i) => set(`s${i}`, start, end, { artist, stageId }));
    const input = inputOf('story', sets, { untimed: 2, picks: Object.fromEntries(sets.map((s, i) => [s.id, DAY[i]![4]])) });
    const [m] = draw({ ...input, clashes: [] });
    expect(Math.min(...m!.texts.map((t) => t.s))).toBeLessThan(3.2);
    expect(posterFaults(m!, SMALLEST.story)).toEqual([]);
  });

  it('the check can fail', () => {
    const [m] = draw(inputOf('story', spread(5)));
    const first = m!.texts[0]!;
    const [clash] = draw(inputOf('print', [set('a', '20:00', '21:00'), set('b', '20:30', '21:30')]));
    expect(tagBars(clash!)).toHaveLength(1);
    const bar = clash!.paths.find((p) => p.d.match(/C/g)?.length === 4)!;
    const moved = { ...bar, d: bar.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x: string, y: string) => `${Number(x) + 50} ${y}`) };
    expect(posterFaults({ ...clash!, paths: [moved] }, 2.3)).toContain('off the page: clash bar');
    expect(posterFaults({ ...m!, texts: [...m!.texts, { ...first, s: 2 }] }, 3.15).length).toBeGreaterThanOrEqual(2);
    expect(posterFaults({ ...m!, windows: [{ y: 0, h: 60 }] }, 3.15)).toEqual(['window 60u tall']);
    // The line that joins two rows, moved over their times.
    expect(clash!.bars).toHaveLength(1);
    const over = clash!.bars.map((b) => ({ ...b, x: b.x + 3.1 }));
    expect(posterFaults({ ...clash!, bars: over }, 2.3)).toContain('collide: 8:30 / join of two rows');
    // Words in the colour of their own bar.
    const words = clash!.texts.find((t) => t.t.includes('clash'))!;
    const same = clash!.texts.map((t) => (t === words ? { ...t, fill: bar.fill } : t));
    expect(posterFaults({ ...clash!, texts: same }, 2.3)).toEqual([`unreadable: ${words.t}`]);
  });
  it('emoji, Chinese, Arabic and accented names stand in full, clear of what follows them', () => {
    const NAMES = ['🔥🔥 DJ Fuego 🔥🔥', '王力宏 演唱會 特別版 現場', 'فرقة الصحراء الكبرى', 'Ólafur Arnalds B2B Çağla Şimşek', '夜の本気ダンス', '🎧⚡️🎶'];
    for (const format of ['lockscreen', 'story', 'print'] as const) {
      for (const n of [1, 2, 6, 12]) {
        const sets = spread(n).map((s, i) => ({ ...s, artist: NAMES[i % NAMES.length]! }));
        const models = draw(inputOf(format, sets));
        for (const m of models) expect(posterFaults(m, SMALLEST[format]), `${format} ${n}`).toEqual([]);
        for (const s of sets) expect(texts(models).join(' ')).toContain(s.artist.normalize('NFC'));
      }
    }
  });
  it('a print page holds all 24 sets of a real day', () => {
    expect(draw(inputOf('print', spread(24)))[0]!.setIds).toHaveLength(24);
  });
  it('an empty day, a very long day label and a day without a date still give a picture', () => {
    const label = 'Day 1 - The Grand Opening Night of the Whole Weekend at the Lake With Fireworks and One Very Long Name';
    for (const format of ['story', 'print'] as const) {
      const empty = draw(inputOf(format, []))[0]!;
      expect(empty.over).toBe(false);
      expect(empty.setIds).toEqual([]);
      expect(posterFaults(empty, SMALLEST[format])).toEqual([]);
    }
    for (const format of ['lockscreen', 'story', 'print'] as const) {
      const [long] = draw(inputOf(format, spread(3), { day: { date: '2027-11-06', label } }));
      expect(posterFaults(long!, SMALLEST[format])).toEqual([]);
      expect(texts([long!]).join(' ')).toContain(label);
      const said = texts(draw(inputOf(format, [set('a', '00:30', '01:30')], { day: undefined })));
      expect(said).toEqual(expect.arrayContaining(['Day 1', 'EDC Orlando 2027', 'After midnight']));
    }
  });
  it('drops the lowest rated first, then the latest', () => {
    const sets = Array.from({ length: 40 }, (_, i) => set(`s${i}`, `${12 + Math.floor(i / 4)}:${String((i % 4) * 15).padStart(2, '0')}`, '23:59'));
    const picks = Object.fromEntries(sets.map((s, i) => [s.id, CYCLE[i % 3]!]));
    const [m] = draw(inputOf('story', sets, { picks }));
    const kept = new Set(m!.setIds);
    expect(kept.size).toBeGreaterThan(5);
    expect(kept.size).toBeLessThan(40);
    const rank = (s: FestivalSet) => CYCLE.indexOf(picks[s.id]!);
    const order = [...sets].sort((a, b) => rank(a) - rank(b));
    expect(order.slice(0, kept.size).every((s) => kept.has(s.id))).toBe(true);
    expect(m!.setIds).toEqual(sets.filter((s) => kept.has(s.id)).map((s) => s.id));
  });
});

describe('what a picture says', () => {
  const FORMATS = ['lockscreen', 'story', 'print'] as const;
  /** Four sets, one in each part of the day, that do not clash. */
  const PARTS = [set('a', '15:00', '16:00'), set('b', '18:00', '19:00'), set('c', '22:00', '23:00'), set('d', '00:30', '01:30')];

  it('AM or PM stands beside every time', () => {
    for (const format of FORMATS) {
      for (const sets of [PARTS.slice(3), PARTS.slice(0, 2), PARTS, spread(12)]) {
        for (const m of draw(inputOf(format, sets))) {
          const at = m.texts.flatMap((t, i) => (t.face === 'time' ? [i] : []));
          expect(at).toHaveLength(m.setIds.length);
          for (const i of at) {
            const [time, period] = [m.texts[i]!, m.texts[i + 1]!];
            const start = sets.find((s) => s.id === m.setIds[at.indexOf(i)])!.startTime;
            expect(period, `${format} ${time.t}`).toMatchObject({ t: Number(start.slice(0, 2)) < 12 ? 'AM' : 'PM', base: time.base });
            expect(period.x).toBeGreaterThan(time.x);
          }
        }
      }
    }
  });
  it('the end time stands with every set that has more than one line', () => {
    for (const format of FORMATS) {
      for (const [sets, word] of [[PARTS.slice(1, 2), 'until'], [PARTS, 'to']] as const) {
        const said = texts(draw(inputOf(format, sets)));
        for (const s of sets) expect(said, format).toContain(`${word} ${Number(s.endTime!.slice(0, 2)) % 12 || 12}:${s.endTime!.slice(3)}`);
        expect(texts(draw(inputOf(format, sets.map((s) => ({ ...s, endTime: '' }))))).join(' ')).not.toMatch(/\b(until|to) \d/);
      }
    }
  });
  it('gives every part of the day its own colour, from the festival', () => {
    const { hue, colour } = posterBand('EDC Orlando 2027');
    for (const [format, theme, head, folds] of [
      ['lockscreen', 'dark', clockHead(hue), foldColours(hue, clockHead(hue))],
      ['lockscreen', 'light', clockHead(hue), paleFolds(colour)],
      ['story', 'dark', colour, foldColours(hue, colour)],
      ['print', 'light', colour, paleFolds(colour)],
    ] as const) {
      const [m] = draw(inputOf(format, PARTS, { theme }));
      const drawn = m!.paths.map((p) => p.fill).filter((fill) => folds.includes(fill));
      expect(drawn, `${format} ${theme}`).toEqual(folds.slice(0, 4));
      expect(new Set([head, ...drawn]).size).toBe(5);
    }
  });
  it('a Story keeps all text below the controls of the apps that show it, and above their reply bar', () => {
    for (const n of [0, 1, 2, 5, 12, 24]) {
      const [m] = draw(inputOf('story', spread(n)));
      const H = (1920 / 1080) * 100;
      for (const t of m!.texts) {
        expect(t.base - POSTER_FACES[t.face].cap * t.s, `${n} sets: ${t.t}`).toBeGreaterThanOrEqual(23.4 - 0.1);
        expect(t.base, `${n} sets: ${t.t}`).toBeLessThanOrEqual(H - 8);
      }
    }
  });
  it('one or two sets on a lock screen end above the first notification', () => {
    const H = (2556 / 1179) * 100;
    for (const sets of [PARTS.slice(0, 1), PARTS.slice(1, 3), [set('x', '20:00', '21:00'), set('y', '20:30', '21:30')], spread(1), spread(2)]) {
      for (const top of [0.38, 0.45, 0.5]) {
        const models = draw(inputOf('lockscreen', sets, { top }));
        expect(models).toHaveLength(1);
        expect(posterFaults(models[0]!, 3.15)).toEqual([]);
        const rows = models[0]!.texts.filter((t) => !t.t.startsWith('Saved'));
        expect(Math.max(...rows.map((t) => t.base + t.s * 0.22)), `${sets.length} sets from ${top}`).toBeLessThanOrEqual(0.785 * H);
      }
    }
  });
  it('says each rating in words: beside its set, or once in a key when a set has one line', () => {
    const words = (m: PosterModel) => m.texts.filter((t) => ['Must', 'Want', 'Maybe'].includes(t.t)).map((t) => t.t);
    for (const format of ['story', 'print'] as const) {
      const [few] = draw(inputOf(format, PARTS));
      expect(words(few!)).toEqual(['Must', 'Want', 'Maybe', 'Must']);
      const [many] = draw(inputOf(format, spread(15)));
      expect(words(many!).sort()).toEqual(['Maybe', 'Must', 'Want']);
      // One icon per set and one per word of the key.
      expect(many!.icons.filter((i) => i.icon !== 'clash')).toHaveLength(many!.setIds.length + 3);
      const [must] = draw(inputOf(format, spread(15), { picks: Object.fromEntries(spread(15).map((s) => [s.id, 'must'])) }));
      expect(words(must!)).toEqual(['Must']);
    }
  });
  it('Story and print say where to make a plan', () => {
    for (const format of ['story', 'print'] as const) {
      for (const n of [0, 1, 4, 15, 24]) expect(texts(draw(inputOf(format, spread(n)))).join(' ')).toMatch(/Make yours at festie\.us$/);
    }
  });
  it('a name that is too wide even at the smallest size becomes "My picks"; a long name of several words stays', () => {
    for (const format of ['story', 'print'] as const) {
      for (const owner of ['M'.repeat(60), '夜'.repeat(40), '🔥'.repeat(30)]) {
        const [m] = draw(inputOf(format, spread(4), { owner }));
        expect(texts([m!]), format).toContain('My picks');
        expect(texts([m!]).join(' ')).not.toContain(owner);
        expect(posterFaults(m!, SMALLEST[format])).toEqual([]);
      }
      for (const owner of ['Maximiliana Alexandra Featherstonehaugh-Cholmondeley', 'محمد عبد الرحمن', '山田太郎', 'DJ 🔥']) {
        const [m] = draw(inputOf(format, spread(4), { owner }));
        expect(texts([m!]).join(' '), format).toContain(`${owner}’s picks`);
        expect(posterFaults(m!, SMALLEST[format])).toEqual([]);
      }
    }
  });
  it('Story and print name the owner; a lock screen never does', () => {
    for (const format of ['story', 'print'] as const) {
      expect(texts(draw(inputOf(format, spread(4))))).toContain('Maya’s picks');
      for (const owner of [null, '  ']) expect(texts(draw(inputOf(format, spread(4), { owner })))).toContain('My picks');
    }
    expect(texts(draw(inputOf('lockscreen', spread(4)))).join(' ')).not.toMatch(/Maya|My picks/);
  });
  it('a set at 00:30 stands last, under "After midnight" with the next calendar date', () => {
    const sets = [set('late', '00:30', '02:00'), set('eve', '23:00', '23:50'), set('aft', '15:00', '16:00')];
    for (const [date, next] of [['2027-11-06', 'Sun, Nov 7'], ['2027-10-31', 'Mon, Nov 1'], ['2027-12-31', 'Sat, Jan 1'], ['2028-02-28', 'Tue, Feb 29']]) {
      for (const format of ['lockscreen', 'story', 'print'] as const) {
        const models = draw(inputOf(format, sets, { day: { date: date!, label: 'Main' } }));
        expect(models.flatMap((m) => m.setIds)).toEqual(['aft', 'eve', 'late']);
        const said = texts(models);
        expect(said.indexOf(`After midnight · ${next}`)).toBeGreaterThan(said.indexOf('Artist eve'));
        expect(said.indexOf(`After midnight · ${next}`)).toBeLessThan(said.indexOf('Artist late'));
      }
    }
    expect(texts(draw(inputOf('story', sets.slice(1)))).join(' ')).not.toContain('After midnight');
  });
  it('tells a clash on the later set, and joins neighbours with a bar', () => {
    const sets = [set('a', '20:00', '21:00'), set('b', '20:30', '21:30'), set('c', '22:00', '23:00'), set('d', '22:15', '22:30'), set('e', '22:45', '23:30')];
    const [m] = draw(inputOf('print', sets));
    // `e` overlaps `c`, which is not the row above it, so the words name the time.
    expect(texts([m!]).filter((t) => t.includes('clash'))).toEqual(['30 min clash', '15 min clash', '15 min clash with 10:00 PM']);
    expect(m!.bars).toHaveLength(2);
    expect(m!.icons.filter((i) => i.icon === 'clash')).toHaveLength(3);
    const apart = draw(inputOf('print', [sets[0]!, sets[2]!]))[0]!;
    expect(texts([apart]).join(' ')).not.toContain('clash');
    expect(apart.bars).toEqual([]);
  });
  it('still tells a clash with a set on the other image', () => {
    const sets = Array.from({ length: 16 }, (_, i) => set(`s${i}`, `${12 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`, `${13 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`));
    const models = draw(inputOf('lockscreen', sets, { top: 0.5 }));
    expect(models.length).toBeGreaterThan(1);
    expect(models.flatMap((m) => m.setIds)).toEqual(sets.map((s) => s.id));
    expect(texts([models[1]!]).some((t) => /^30 min clash with \d/.test(t))).toBe(true);
    models.forEach((m, i) => expect(texts([m]).join(' ')).toContain(`${i + 1} of ${models.length}`));
  });
  it('sizes tell the rating: every Must name is as large as the others and larger than the rest', () => {
    const sets = ['Aaa', 'Bbbbbb', 'Cc', 'Dddd', 'Eee', 'Ffffff'].map((artist, i) => set(`s${i}`, `${14 + i}:00`, `${14 + i}:50`, { artist }));
    const [m] = draw(inputOf('story', sets));
    const size = (artist: string) => m!.texts.find((t) => t.t === artist)!.s;
    expect(size('Aaa')).toBe(size('Dddd'));
    expect(size('Aaa')).toBeGreaterThan(size('Bbbbbb'));
    expect(m!.icons.map((i) => [i.icon, i.solid])).toEqual(expect.arrayContaining([['must', true], ['want', false], ['maybe', false]]));
  });
  it('a line never breaks inside one artist, and an accent counts as one letter', () => {
    const [m] = draw(inputOf('lockscreen', [...spread(3), set('b2b', '23:30', '23:50', { artist: 'Dom Dolla B2B John Summit B2B Mau P' })]));
    const lines = m!.texts.filter((t) => /Dolla|Summit|Mau P/.test(t.t)).map((t) => t.t);
    expect(lines.join(' ')).toBe('Dom Dolla B2B John Summit B2B Mau P');
    for (const act of ['Dom Dolla', 'John Summit', 'Mau P']) expect(lines.some((l) => l.includes(act))).toBe(true);
    expect(texts(draw(inputOf('story', [set('u', '20:00', '21:00', { artist: 'Obsku\u0302r' })])))).toContain('Obsk\u00fbr');
  });
  it.each([['(+)', '(+)'], ['with no separator of its own', undefined]])('a name breaks before the separator of the festival: %s', (_, b2bSeparator) => {
    const word = b2bSeparator ?? 'B2B';
    const acts = ['Dom Dolla', `${word} John Summit`, `${word} Mau P`];
    const day = [...spread(3), set('b2b', '23:30', '23:50', { artist: acts.join(' ') })];
    const [m] = draw(inputOf('lockscreen', day, { festival: { name: 'EDC Orlando 2027', b2bSeparator } }));
    const lines = m!.texts.filter((t) => /Dolla|Summit|Mau P/.test(t.t)).map((t) => t.t);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe(acts.join(' '));
    for (const line of lines) expect(line.endsWith(word), line).toBe(false);
    for (const act of acts) expect(lines.some((l) => l.includes(act)), act).toBe(true);
  });
  it('prints dark ink on white paper, and keeps the Story on the Stage ground', () => {
    const [print] = draw(inputOf('print', spread(6)));
    expect(print).toMatchObject({ ground: '#ffffff', sheet: null, logo: { ink: 'one' } });
    expect(print!.icons.every((i) => i.color === colorsDaylight.text.primary || i.icon === 'clash')).toBe(true);
    const [story] = draw(inputOf('story', spread(6)));
    expect(story!.ground).toBe(colors.bg.primary);
    expect(story!.paths.at(-1)!.fill).not.toBe(colors.bg.primary);
    for (const m of [print!, story!]) expect(m.paths.some((p) => p.fill === colors.accent.aqua)).toBe(true);
    // On a lock screen the strip would be the brightest thing in the dark, so there is only the name.
    const [lock] = draw(inputOf('lockscreen', spread(6), { theme: 'light' }));
    expect(lock).toMatchObject({ ground: colors.bg.primary, sheet: { color: '#ffffff' }, logo: { ink: 'daylight' } });
    expect(lock!.paths.some((p) => p.fill === colors.accent.aqua)).toBe(false);
  });
  it('the cloth windows cover the flag without a gap, and cut on whole pixels', () => {
    for (const format of ['lockscreen', 'story', 'print'] as const) {
      const [m] = draw(inputOf(format, spread(6)));
      let y = 0;
      for (const w of m!.windows) {
        expect(w.y).toBeCloseTo(y, 9);
        y = w.y + w.h;
        const px = (y * m!.width) / 100;
        expect(px).toBeCloseTo(Math.round(px), 6);
      }
    }
  });
});
