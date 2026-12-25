import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SharePoster } from '@festie/shared/utils/sharePoster';
import { expectedParts, num, pictureCases, type DrawnParts } from '@festie/shared/utils/sharePoster.fixture';
import PosterFrame from '../components/wrap/PosterFrame';
import PosterLockup from '../components/wrap/PosterLockup';

vi.mock('react-native', () => ({ Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('../hooks/useTokens', () => ({
  posterFont: (weight: number, display: boolean) => ({ fontFamily: `${display ? 'Clash Display' : 'Space Grotesk'} ${weight}` }),
}));

/** The props that the test reads, of any element in the tree. */
interface Props {
  children?: ReactNode;
  style: { left: number; top: number; width: number; height: number; fontSize: number; fontFamily: string; textAlign: string; color: string; backgroundColor: string };
  width: number;
  height: number;
  fill: string;
  d: string;
  allowFontScaling?: boolean;
}
const childrenOf = (node: ReactElement<Props>) =>
  Children.toArray(node.props.children as ReactNode).filter((c): c is ReactElement<Props> => isValidElement(c));
const paths = (svg: ReactElement<Props>) => childrenOf(svg).map((p) => p.props);

/** The picture as the phone draws it, in the form of the shared model. */
function drawnParts(model: SharePoster, pointScale?: number) {
  const root = PosterFrame({ model, pointScale }) as ReactElement<Props>;
  const parts = childrenOf(root);
  const svgs = parts.filter((p) => p.type === 'Svg');
  const windows = svgs.slice(0, model.windows.length);
  const texts = parts.filter((p) => p.type === 'Text');
  const box = parts.at(-1)!;
  const mark = childrenOf(box)[0]!;
  const logo = PosterLockup(mark.props) as ReactElement<Props>;
  const drawn: DrawnParts = {
    size: [root.props.style.width, root.props.style.height],
    ground: root.props.style.backgroundColor,
    cloth: paths(windows[0]!).map((p) => [p.fill, p.d]),
    icons: svgs.slice(windows.length).map((i) => [num(i.props.style.left), num(i.props.style.top), num(i.props.width), paths(i)[0]!.fill, paths(i).map((p) => p.d)]),
    texts: texts.map(({ props: { style, children } }) => [
      children, style.textAlign, num(style.textAlign === 'right' ? root.props.style.width - style.left - style.width : style.left),
      num(style.top), num(style.fontSize), style.fontFamily, style.color,
    ]),
    logo: [num(box.props.style.left), num(box.props.style.top), num(logo.props.height), paths(logo).map((p) => [p.fill, p.d])],
  };
  return { drawn, windows, texts };
}

describe('the phone PosterFrame', () => {
  // The web test compares its own frame with the same parts, so both apps draw one picture.
  it.each(pictureCases())('draws the shared picture: %s', (_name, model) => {
    expect(drawnParts(model).drawn).toEqual(expectedParts(model));
  });

  it.each(pictureCases())('draws the whole cloth in every window, for Android: %s', (_name, model) => {
    const { windows } = drawnParts(model);
    expect(windows).toHaveLength(model.windows.length);
    for (const w of windows) expect(paths(w).map((p) => p.d)).toEqual(model.paths.map((p) => p.d));
    // Android fails to capture one tall Svg.
    for (const w of windows) expect(w.props.height).toBeLessThanOrEqual(700);
  });

  it('ignores the text size of the phone, and a preview is the same picture made smaller', () => {
    const model = pictureCases()[0]![1];
    for (const t of drawnParts(model).texts) expect(t.props.allowFontScaling).toBe(false);
    const small = drawnParts(model, 0.25);
    expect(small.drawn.size).toEqual([model.width / 4, model.height / 4]);
    small.texts.forEach((t, i) => expect(t.props.style.fontSize * 4).toBeCloseTo(drawnParts(model).texts[i]!.props.style.fontSize, 6));
  });
});
