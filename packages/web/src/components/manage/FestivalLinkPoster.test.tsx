import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import FestivalLinkPoster from './FestivalLinkPoster';

describe('FestivalLinkPoster', () => {
  it('draws the code in the white place that the shared layout keeps free for it', () => {
    const [name, link] = ['Moonlit Orchard Fest 2027', 'https://festie.us/f/moonlit-orchard-2027'];
    const { container } = render(<FestivalLinkPoster name={name} dates={null} link={link} />);
    const { code, width, ink, ground } = qrPosterLayout(name, link, null);
    // The code is the only drawing with crisp edges.
    const svg = container.querySelector('svg:has(path[shape-rendering="crispEdges"])')!;
    const { style } = svg.parentElement!;
    expect(style.position).toBe('absolute');
    const drawn = [style.left, style.top, svg.getAttribute('width'), svg.getAttribute('height')].map((v) => parseFloat(v!));
    [code.x, code.y, code.size, code.size].forEach((v, i) => expect(drawn[i]).toBeCloseTo((v * width) / 100, 3));
    expect(Array.from(svg.querySelectorAll('path'), (p) => p.getAttribute('fill'))).toEqual([ground, ink]);
  });
});
