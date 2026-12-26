import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { FESTIE_NAME_FLAG_PATH, FESTIE_NAME_LETTERS_PATH } from '@festie/shared/brand';
import type { FestivalDay, FestivalSet, Priority, Stage } from '@festie/shared/types';
import { buildLockscreenPictures, buildScheduleImageModel, type LockscreenInput } from '@festie/shared/utils';
import { onePoster, type PosterModel } from '@festie/shared/utils/dayPoster';
import { PICTURE_CASES, expectedPicture, kinds, num, type Picture } from '@festie/shared/utils/posterPicture.fixture';
import { spaced } from '@festie/shared/utils/posterType';
import LockscreenPoster from './LockscreenPoster';
import ScheduleImagePoster from './ScheduleImagePoster';

const RATINGS: Priority[] = ['must', 'want-to-see', 'maybe'];
const sets = Array.from({ length: 6 }, (_, i) => ({
  id: `s${i}`,
  artist: `Artist Number ${i}`,
  stageId: i % 2 ? 'a' : 'b',
  dayIndex: 0,
  startTime: `${15 + i}:00`,
  // Set 1 runs into set 2, so the picture has a clash.
  endTime: i === 1 ? '17:20' : `${15 + i}:50`,
})) as FestivalSet[];
const picks = Object.fromEntries(sets.map((s, i) => [s.id, RATINGS[i % 3]!]));
const day = {
  festival: { name: 'Test Festival' },
  sets,
  stages: [{ id: 'a', name: 'North', color: '#00e8d0' }, { id: 'b', name: 'South', color: '#ff3366' }] as Stage[],
  days: [{ id: 'd0', label: 'Friday', date: '2026-06-12' }] as FestivalDay[],
  picks,
  dayIndex: 0,
};
const lockscreen = (o: Partial<LockscreenInput>) =>
  buildLockscreenPictures({ ...day, mode: 'picks', theme: 'dark', width: 1179, height: 2556, savedAt: new Date(2026, 5, 1, 12, 0), ...o });
const story = onePoster(buildScheduleImageModel({ ...day, format: 'story', owner: 'Maya' }).poster);
const print = onePoster(buildScheduleImageModel({ ...day, format: 'print' }).poster);
const light = lockscreen({ theme: 'light' }).pages[0]!.poster;

const all = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];

type Props = Record<string, unknown> & { style?: Record<string, number | string>; children?: ReactNode };
type El = ReactElement<Props>;
const elements = (node: ReactNode): El[] =>
  Children.toArray(node).flatMap((child) => (isValidElement<Props>(child) ? [child, ...elements(child.props.children)] : []));
const pathsOf = (el: El) => elements(el.props.children).map((p) => [p.props.fill, p.props.d]);

/** The boxes that the component returns, read from its elements: jsdom would drop or rewrite some of the styles. */
function readWeb(model: PosterModel): Picture {
  const root = (ScheduleImagePoster as (p: { model: PosterModel }) => El)({ model });
  const s = root.props.style!;
  const out: Picture = { size: [num(s.width), num(s.height)], ground: s.backgroundColor, sheet: null, cloth: [], bars: [], icons: [], texts: [], logo: [], order: [] };
  for (const el of Children.toArray(root.props.children) as El[]) {
    const { style: st = {}, viewBox } = el.props;
    const name = el.props['data-poster'];
    if (name === 'cloth') {
      out.cloth = pathsOf(el);
      out.order.push('cloth');
    } else if (name === 'lockup') {
      out.logo = [num(st.left), num(st.top), num(el.props.width), num(el.props.height), viewBox, pathsOf(el)];
      out.order.push('logo');
    } else if (el.type === 'svg') {
      const { fill, stroke, strokeWidth } = el.props;
      const parts = elements(el.props.children).map((p) => [p.props.d, p.props.fill ?? fill, p.props.strokeWidth ?? strokeWidth, stroke]);
      out.icons.push([num(st.left), num(st.top), num(el.props.width), num(el.props.height), viewBox, parts]);
      out.order.push('icons');
    } else if (st.whiteSpace === 'pre') {
      const x = st.right !== undefined ? num(out.size[0]! - parseFloat(String(st.right))) : num(st.left);
      const align = st.right !== undefined ? 'right' : st.transform ? 'center' : 'left';
      const face = `${String(st.fontFamily).split("'")[1]} ${st.fontWeight}`;
      out.texts.push([el.props.children, align, x, num(st.top), num(st.fontSize), num(parseFloat(String(st.fontSize)) * Number(st.lineHeight)), face, st.color, st.fontVariantNumeric === 'tabular-nums']);
      out.order.push('texts');
    } else if (st.borderRadius !== undefined) {
      out.bars.push([num(st.left), num(st.top), num(st.width), num(st.height), num(st.borderRadius), st.backgroundColor]);
      out.order.push('bars');
    } else {
      out.sheet = [num(st.top), st.backgroundColor];
      out.order.push('sheet');
    }
  }
  return { ...out, order: kinds(out.order) };
}

// The phone has the same test for its component (poster-same-picture.test.ts), against the same boxes.
describe('the web app draws the shared picture', () => {
  it.each(PICTURE_CASES)('%s: same cloth, bars, icons, words, places, sizes, colours and order', (_, build) => {
    const models = build();
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) expect(readWeb(model)).toEqual(expectedPicture(model));
  });
});

describe('ScheduleImagePoster', () => {
  it.each<[string, PosterModel]>([['Story', story], ['print', print], ['light lock screen', light]])('draws the whole %s model, each part once', (_name, model) => {
    const { container } = render(<ScheduleImagePoster model={model} />);
    expect(all(container, '[data-face]').map((e) => e.textContent)).toEqual(model.texts.map((t) => spaced(t.t, t.face)));
    // One piece over the whole picture: two pieces show a line between them in the scaled preview.
    const cloths = all(container, '[data-poster="cloth"]');
    expect(cloths.map((e) => e.getAttribute('viewBox'))).toEqual([`0 0 100 ${model.height / (model.width / 100)}`]);
    expect(all(cloths[0]!, 'path').map((p) => [p.getAttribute('fill'), p.getAttribute('d')])).toEqual(model.paths.map((p) => [p.fill, p.d]));
    const marks = ['must', 'want', 'maybe', 'clash'].flatMap((icon) => all(container, `[data-poster="${icon}"]`));
    expect(marks).toHaveLength(model.icons.length);
    expect(model.icons.some((i) => i.icon === 'clash')).toBe(true);
  });

  it('puts a text on its baseline, whichever side it is set from', () => {
    const at = (align?: 'right' | 'center') => {
      const text = { t: 'Friday', x: 40, base: 20, s: 10, face: 'title' as const, fill: '#ffffff', ...(align && { align }) };
      const { container } = render(<ScheduleImagePoster model={{ ...story, width: 1000, texts: [text] }} />);
      return all(container, '[data-face]')[0]!.style;
    };
    // Clash Display in a box of line height 1.3: the baseline is (1.3 - 0.89 - 0.25) / 2 + 0.89 = 0.97 em under the top.
    expect(parseFloat(at().top)).toBeCloseTo(200 - 97, 5);
    expect(at().left).toBe('400px');
    expect(at('right').right).toBe('600px');
    expect(at('center').transform).toBe('translateX(-50%)');
  });

  it('does not take over the letter and word spacing of the page, which the model did not measure', () => {
    const { container } = render(<div style={{ letterSpacing: '-0.01em', wordSpacing: '0.1em' }}><ScheduleImagePoster model={story} /></div>);
    const text = getComputedStyle(all(container, '[data-face]')[0]!);
    expect([text.letterSpacing, text.wordSpacing].map(parseFloat)).toEqual([0, 0]);
  });

  it('draws the Festie name once: in one dark ink on the aqua strip, in the palette of the ground elsewhere', () => {
    const fills = (model: PosterModel) => {
      const { container } = render(<ScheduleImagePoster model={model} />);
      const [logo, ...more] = all(container, '[aria-label="Festie"]');
      expect(more).toEqual([]);
      const paths = all(logo!, 'path');
      expect(paths.map((p) => p.getAttribute('d'))).toEqual([FESTIE_NAME_FLAG_PATH, FESTIE_NAME_LETTERS_PATH]);
      return paths.map((p) => p.getAttribute('fill'));
    };
    expect(fills(story)).toEqual(['#0a0a0a', '#0a0a0a']);
    expect(fills(print)).toEqual(['#0a0a0a', '#0a0a0a']);
    expect(fills(light)).toEqual(['#0b0b12', '#0b0b12']);
    expect(fills(lockscreen({}).pages[0]!.poster)).toEqual(['#00e8d0', '#eaeaf2']);
  });
});

describe('LockscreenPoster', () => {
  const words = (o: Partial<LockscreenInput>) => {
    const model = lockscreen(o);
    const { container } = render(<LockscreenPoster model={model} page={model.pages[0]!} />);
    return container.textContent!;
  };

  it('draws the grid on the flag for a full day, and no grid for picks', () => {
    expect(words({ mode: 'full' })).toContain('North');
    expect(words({ mode: 'full' })).toContain('Full lineup');
    expect(lockscreen({}).pages[0]!.grid).toBeNull();
  });

  // The phone has the same test for its component (lockscreen-grid-ring.test.ts).
  it('draws the ring of a pick at its own width, and keeps the text below the ring', () => {
    for (const theme of ['dark', 'light'] as const) {
      const model = lockscreen({ mode: 'full', theme });
      const [page] = model.pages;
      const blocks = page!.grid!.blocks.flatMap((b) => [b, { ...b, textPadU: 0.05, ringU: b.ringU && 0.2 }]);
      const root = (LockscreenPoster as (p: { model: typeof model; page: typeof page }) => El)({ model, page: { ...page!, grid: { ...page!.grid!, blocks } } });
      const [body] = Children.toArray(root.props.children) as El[];
      const boxes = elements((body!.type as (p: Props) => El)(body!.props)).filter((e) => e.props.style?.boxSizing === 'border-box');
      expect(boxes).toHaveLength(blocks.length);
      expect(blocks.filter((b) => b.ringU)).toHaveLength(theme === 'light' ? 12 : 4);
      const u = model.width / 100;
      blocks.forEach((b, i) => {
        const { boxShadow, padding } = boxes[i]!.props.style!;
        const colour = b.ring ? model.palette.text : b.outline;
        expect(boxShadow, `${theme} ${b.artist}`).toBe(b.ringU ? `inset 0 0 0 ${b.ringU * u}px ${colour}` : undefined);
        expect(parseFloat(String(padding))).toBeCloseTo(Math.max(b.textPadU, b.ringU) * u, 5);
      });
    }
  });

  // The phone has the same test for its component (lockscreen-grid-ring.test.ts).
  it('draws each stage name at the size of its column, with all dots on one line', () => {
    const names = ['Mainstage', 'Kinetic', 'Circuit', 'Forest', 'Amphitheatre', 'Cosmic', 'Stereo', 'Neon'];
    const model = lockscreen({
      mode: 'full',
      stages: names.map((name, i) => ({ id: `st${i}`, name, color: '#00e8d0' })) as Stage[],
      sets: names.map((_, i) => ({ ...sets[0]!, id: `m${i}`, stageId: `st${i}` })),
    });
    const { container } = render(<LockscreenPoster model={model} page={model.pages[0]!} />);
    const { columns, labelSizeU } = model.pages[0]!.grid!;
    const u = model.width / 100;
    const rows = columns.map((c) => all(container, 'div').find((e) => e.textContent === c.short && e.style.display === 'flex')!);
    rows.forEach((row, i) => expect(parseFloat(row.style.fontSize), columns[i]!.short).toBeCloseTo(columns[i]!.sizeU * u, 3));
    expect(new Set(columns.map((c) => c.sizeU)).size).toBeGreaterThan(1);
    expect(new Set(rows.map((row) => row.style.height)).size).toBe(1);
    expect(parseFloat(rows[0]!.style.height)).toBeGreaterThan(labelSizeU * u);
  });

  it('shows the key to the pick marks only when a set in the picture is picked', () => {
    expect(words({ mode: 'full' })).toMatch(/must.*want.*maybe/);
    expect(words({ mode: 'full' })).not.toContain('pick');
    expect(words({ mode: 'full', picks: {} })).not.toMatch(/must|want|maybe/);
  });
});
