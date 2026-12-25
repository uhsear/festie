import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { CLOTH_PATH, FLAG_PLANTS_VIEWBOX, POLE_PATH } from '@festie/shared/brand/flagPlants';
import FlagPlants from './FlagPlants';

const reducedMotion = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/reducedMotion', () => ({ prefersReducedMotion: () => reducedMotion.on }));

afterEach(() => {
  reducedMotion.on = false;
  vi.restoreAllMocks();
});

/** What each part was told to do, by its name. */
function watchParts() {
  const cancel = vi.fn();
  const parts: Record<string, { frames: Keyframe[]; options: KeyframeAnimationOptions }> = {};
  vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, frames, options) {
    parts[this.getAttribute('data-part') ?? '?'] = { frames: frames as Keyframe[], options: options as KeyframeAnimationOptions };
    return { cancel } as unknown as Animation;
  });
  return { parts, cancel };
}

describe('FlagPlants', () => {
  it('draws the still flag, hidden from screen readers, with a ring that shows only while it runs', () => {
    const { container } = render(<FlagPlants />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('viewBox', FLAG_PLANTS_VIEWBOX);
    expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual([POLE_PATH, CLOTH_PATH]);
    expect(svg.querySelector('[data-part=ring]')).toHaveAttribute('opacity', '0');
  });

  it('moves by scale and opacity only, ends on the still flag within 500 ms and holds nothing after it', () => {
    const { parts } = watchParts();
    render(<FlagPlants />);
    expect(Object.keys(parts).sort()).toEqual(['cloth', 'ground', 'pole', 'ring']);
    for (const { frames, options } of Object.values(parts)) {
      for (const frame of frames) {
        expect(Object.keys(frame).filter((key) => !['transform', 'opacity', 'offset'].includes(key))).toEqual([]);
        expect(frame.transform).toMatch(/^scale[XY]?\([\d.]+\)$/);
      }
      expect(Number(options.delay) + Number(options.duration)).toBeLessThanOrEqual(500);
      expect(options.fill).toBe('backwards');
    }
    expect(parts.cloth!.frames.map((f) => [f.transform, f.offset])).toEqual([['scaleX(0)', 0], ['scaleX(1.03)', 0.7], ['scaleX(1)', 1]]);
    expect(parts.pole!.frames.at(-1)!.transform).toBe('scaleY(1)');
    expect(parts.ring!.frames.map((f) => f.opacity)).toEqual([1, 0]);
  });

  it('stops when the page goes', () => {
    const { cancel } = watchParts();
    render(<FlagPlants />).unmount();
    expect(cancel).toHaveBeenCalledTimes(4);
  });

  it('shows the still flag at once with reduced motion', () => {
    reducedMotion.on = true;
    const { parts } = watchParts();
    const { container } = render(<FlagPlants />);
    expect(parts).toEqual({});
    expect(container.querySelectorAll('path')).toHaveLength(2);
  });
});
