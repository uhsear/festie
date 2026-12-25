import { describe, expect, it, vi } from 'vitest';
import { Children, isValidElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import type { PosterModel } from '@festie/shared/utils/dayPoster';
import { PICTURE_CASES, expectedPicture, kinds, num, type Picture } from '@festie/shared/utils/posterPicture.fixture';
import MobilePoster from '../components/ScheduleImagePoster';

/**
 * Both apps draw the same model. This test calls the component and reads the boxes that it returns, so it finds a
 * wrong position, size, colour or order, not only a missing name in the source. The web app has the same test for
 * its component (ScheduleImagePoster.test.tsx), against the same boxes.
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
const paths = (el: El) => all(el.props.children).map((p) => [p.props.fill, p.props.d]);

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
    // react-native-svg cuts its width and height to whole points; only the smallest size in the style is exact.
    if (el.type === 'Svg') expect([st.minWidth, st.minHeight]).toEqual([el.props.width, el.props.height]);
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

describe('the phone draws the shared picture', () => {
  it.each(PICTURE_CASES)('%s: same cloth, bars, icons, words, places, sizes, colours and order', (_, build) => {
    const models = build();
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) {
      // The size of a saved file and of a small preview.
      for (const pointScale of [1, 1 / 4]) expect(readMobile(model, pointScale)).toEqual(expectedPicture(model));
    }
  });
});
