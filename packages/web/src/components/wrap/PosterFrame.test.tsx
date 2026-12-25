import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { SharePoster } from '@festie/shared/utils/sharePoster';
import { expectedParts, num, pictureCases, type DrawnParts } from '@festie/shared/utils/sharePoster.fixture';
import PosterFrame from './PosterFrame';

const paths = (svg: Element) => Array.from(svg.querySelectorAll('path'));
const color = (value: string) => {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
  return rgb ? `#${rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : value;
};

/** The picture as the web draws it, in the form of the shared model. */
function drawnParts(model: SharePoster): DrawnParts {
  const { container } = render(<PosterFrame model={model} />);
  const root = container.firstElementChild as HTMLElement;
  const logo = root.querySelector<SVGElement>('[data-poster="lockup"]')!;
  const box = logo.parentElement!.style;
  return {
    size: [num(root.style.width), num(root.style.height)],
    ground: color(root.style.backgroundColor),
    cloth: paths(root.querySelector('[data-poster="cloth"]')!).map((p) => [p.getAttribute('fill'), p.getAttribute('d')]),
    icons: Array.from(root.querySelectorAll<SVGElement>('[data-poster="must"]')).map((i) => [
      num(i.style.left), num(i.style.top), num(i.getAttribute('width')), i.getAttribute('fill'), paths(i).map((p) => p.getAttribute('d')),
    ]),
    texts: Array.from(root.querySelectorAll<HTMLElement>('[data-face]')).map(({ textContent, style }) => [
      textContent, style.right ? 'right' : 'left', num(style.right || style.left), num(style.top), num(style.fontSize),
      `${/'([^']+)'|"([^"]+)"/.exec(style.fontFamily)!.slice(1).find(Boolean)} ${style.fontWeight}`, color(style.color),
    ]),
    logo: [num(box.left), num(box.top), num(logo.getAttribute('height')), paths(logo).map((p) => [p.getAttribute('fill'), p.getAttribute('d')])],
  };
}

describe('PosterFrame', () => {
  // The phone test compares its own frame with the same parts, so both apps draw one picture.
  it.each(pictureCases())('draws the shared picture: %s', (_name, model) => {
    expect(drawnParts(model)).toEqual(expectedParts(model));
  });

  it('keeps the letter spacing of the page out of the picture', () => {
    const { container } = render(<PosterFrame model={pictureCases()[0]![1]} />);
    expect(container.firstElementChild).toHaveStyle({ letterSpacing: '0', wordSpacing: '0', textAlign: 'left' });
  });
});
