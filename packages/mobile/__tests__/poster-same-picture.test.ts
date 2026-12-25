import { describe, expect, it, vi } from 'vitest';
import { Children, isValidElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import type { FestivalDay, FestivalSet, Priority, Stage } from '@festie/shared/types';
import { buildLockscreenPictures, buildScheduleImageModel, type LockscreenInput } from '@festie/shared/utils';
import { onePoster, type PosterModel } from '@festie/shared/utils/dayPoster';
import { EDC_SETS, EDC_STAGES } from '@festie/shared/utils/lockscreen.fixture';
import WebPoster from '../../web/src/components/features/ScheduleImagePoster';
import MobilePoster from '../components/ScheduleImagePoster';

/**
 * Both apps draw the same model. This test calls both components and reads the boxes that they return, so it
 * finds a wrong position, size, colour or order, not only a missing name in the source.
 */
vi.mock('react-native', () => ({ View: 'View', Text: 'Text' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('../hooks/useTokens', () => ({
  posterFont: (weight: number, display = false) => ({ fontFamily: `${display ? 'Clash Display' : 'Space Grotesk'} ${weight}` }),
}));

type Props = Record<string, unknown> & { style?: Record<string, number | string>; children?: ReactNode };
type El = ReactElement<Props>;
const all = (node: ReactNode): El[] =>
  Children.toArray(node).flatMap((child) => (isValidElement<Props>(child) ? [child, ...all(child.props.children)] : []));
const num = (v: unknown) => Math.round(parseFloat(String(v)) * 1000) / 1000;
const paths = (el: El) => all(el.props.children).map((p) => [p.props.fill, p.props.d]);

interface Picture {
  size: number[];
  ground: unknown;
  sheet: unknown[] | null;
  cloth: unknown[][];
  bars: unknown[][];
  icons: unknown[][];
  /** Text, anchor x, top, size, line height, face, colour, figures. */
  texts: unknown[][];
  logo: unknown[];
  order: string[];
}
const kinds = (order: string[]) => order.filter((k, i) => k !== order[i - 1]);

function readWeb(model: PosterModel): Picture {
  const root = (WebPoster as (p: { model: PosterModel }) => El)({ model });
  const parts = Children.toArray(root.props.children) as El[];
  const s = root.props.style!;
  const out: Picture = { size: [num(s.width), num(s.height)], ground: s.backgroundColor, sheet: null, cloth: [], bars: [], icons: [], texts: [], logo: [], order: [] };
  for (const el of parts) {
    const { style: st = {}, viewBox } = el.props;
    const name = el.props['data-poster'];
    if (name === 'cloth') { out.cloth = paths(el); out.order.push('cloth'); }
    else if (name === 'lockup') { out.logo = [num(st.left), num(st.top), num(el.props.width), num(el.props.height), viewBox, paths(el)]; out.order.push('logo'); }
    else if (el.type === 'svg') {
      const { fill, stroke, strokeWidth } = el.props;
      const parts2 = all(el.props.children).map((p) => [p.props.d, p.props.fill ?? fill, p.props.strokeWidth ?? strokeWidth, stroke]);
      out.icons.push([num(st.left), num(st.top), num(el.props.width), num(el.props.height), viewBox, parts2]);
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
    } else { out.sheet = [num(st.top), st.backgroundColor]; out.order.push('sheet'); }
  }
  return { ...out, order: kinds(out.order) };
}

function readMobile(model: PosterModel, pointScale: number): Picture {
  const draw = (MobilePoster as unknown as { type: ComponentType }).type as unknown as (p: { model: PosterModel; pointScale: number }) => El;
  const root = draw({ model, pointScale });
  const parts = Children.toArray(root.props.children) as El[];
  const px = (v: unknown) => num(Number(v) / pointScale);
  const s = root.props.style!;
  const out: Picture = { size: [px(s.width), px(s.height)], ground: s.backgroundColor, sheet: null, cloth: [], bars: [], icons: [], texts: [], logo: [], order: [] };
  const u = model.width / 100;
  let clothEnd = 0;
  for (const el of parts) {
    const { style: st = {}, viewBox } = el.props;
    if (el.type === 'Text') {
      const align = String(st.textAlign);
      const share = { left: 0, center: 0.5, right: 1 }[align]!;
      expect(el.props).toMatchObject({ allowFontScaling: false, numberOfLines: 1 });
      expect(st.includeFontPadding).toBe(false);
      out.texts.push([el.props.children, align, num((Number(st.left) + share * Number(st.width)) / pointScale), px(st.top), px(st.fontSize), px(st.lineHeight), st.fontFamily, st.color, String(st.fontVariant ?? '') === 'tabular-nums']);
      out.order.push('texts');
    } else if (el.props.preserveAspectRatio === 'none') {
      // Every piece holds the whole cloth and starts where the one above it ends.
      const [, y, , h] = String(viewBox).split(' ').map(Number);
      expect([px(st.top), px(el.props.height), px(el.props.width)]).toEqual([num(y! * u), num(h! * u), model.width]);
      expect(num(y)).toBe(num(clothEnd));
      expect(h!).toBeLessThanOrEqual(52.5);
      clothEnd = y! + h!;
      if (out.cloth.length) expect(paths(el)).toEqual(out.cloth);
      out.cloth = paths(el);
      out.order.push('cloth');
    } else if (el.props.accessibilityLabel === 'Festie') {
      out.logo = [px(st.left), px(st.top), px(el.props.width), px(el.props.height), viewBox, paths(el)];
      out.order.push('logo');
    } else if (el.type === 'Svg') {
      const icon = all(el.props.children).map((p) => [p.props.d, p.props.fill, p.props.strokeWidth, p.props.stroke]);
      out.icons.push([px(st.left), px(st.top), px(el.props.width), px(el.props.height), viewBox, icon]);
      out.order.push('icons');
    } else if (st.borderRadius !== undefined) {
      out.bars.push([px(st.left), px(st.top), px(st.width), px(st.height), px(st.borderRadius), st.backgroundColor]);
      out.order.push('bars');
    } else { out.sheet = [px(st.top), st.backgroundColor]; out.order.push('sheet'); }
  }
  // The pieces reach the last point of the cloth that is on the page.
  const lowest = Math.max(...model.paths.map((p) => Math.max(...[...p.d.matchAll(/-?[\d.]+[ ,](-?[\d.]+)/g)].map((m) => Number(m[1])))));
  expect(clothEnd).toBeGreaterThanOrEqual(Math.min(lowest, model.height / u) - 0.1);
  return { ...out, order: kinds(out.order) };
}

const stages = EDC_STAGES.map(([id, name, color]) => ({ id, name, color, festivalId: 'f', createdAt: '', updatedAt: '' })) as Stage[];
const sets = EDC_SETS.map(([id, artist, stageId, startTime, endTime, dayIndex]) => ({
  id, festivalId: 'f', stageId, startTime, endTime, artist, dayIndex, createdAt: '', updatedAt: '',
})) as FestivalSet[];
const days = ['Friday', 'Saturday', 'Sunday'].map((label, i) => ({ id: `d${i}`, festivalId: 'f', date: `2026-11-0${6 + i}`, label, dayIndex: i })) as FestivalDay[];
const CYCLE: Priority[] = ['must', 'want-to-see', 'maybe'];
const friday = sets.filter((s) => s.dayIndex === 0);
const picksOf = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [friday[Math.floor((i * friday.length) / n)]!.id, CYCLE[i % 3]!]));
const base = { festival: { name: 'EDC Orlando 2026', b2bSeparator: 'B2B' }, sets, stages, days, dayIndex: 0 };
const lock = (over: Partial<LockscreenInput>) =>
  buildLockscreenPictures({ ...base, picks: {}, mode: 'picks', theme: 'dark', width: 1179, height: 2556, savedAt: new Date(2026, 10, 3, 14, 41), ...over }).pages.map((p) => p.poster);
const image = (format: 'story' | 'print', n: number) => onePoster(buildScheduleImageModel({ ...base, picks: picksOf(n), format, owner: 'Maya' }).poster);

const CASES: [string, () => PosterModel[]][] = [
  ['lock screen, 1 pick', () => lock({ picks: picksOf(1) })],
  ['lock screen, 9 picks, light', () => lock({ picks: picksOf(9), theme: 'light' })],
  ['lock screen, 12 picks, widgets', () => lock({ picks: picksOf(12), clock: 'widgets' })],
  ['lock screen, head of a full day', () => lock({ mode: 'full', picks: picksOf(3) })],
  ['Story, 9 picks', () => [image('story', 9)]],
  ['Story, 30 picks', () => [image('story', 30)]],
  ['print, 24 picks', () => [image('print', 24)]],
];

describe('web and mobile draw the same picture', () => {
  it.each(CASES)('%s: same cloth, bars, icons, words, places, sizes, colours and order', (_, build) => {
    const models = build();
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) {
      const web = readWeb(model);
      expect(web.texts).toHaveLength(model.texts.length);
      expect(web.cloth).toHaveLength(model.paths.length);
      expect(web.icons).toHaveLength(model.icons.length);
      expect(web.bars).toHaveLength(model.bars.length);
      // The size of a saved file and of a small preview.
      for (const pointScale of [1, 1 / 4]) expect(readMobile(model, pointScale)).toEqual(web);
    }
  });
});
