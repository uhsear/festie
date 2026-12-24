import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGlide } from './useGlide';

let resized: () => void;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe() {}
    disconnect() {}
  });
  // jsdom has no layout: each item reads its place from data-x.
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return Number(this.dataset.x);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Strip({ on, shift = 0, thumbKey }: { on: string | null; shift?: number; thumbKey?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useGlide(ref, on);
  return (
    <div ref={ref} data-testid="track" style={{ width: '146.5px' }}>
      <span key={thumbKey} className="glide-thumb" />
      {['a', 'b', 'c'].map((key, i) => (
        <button key={key} data-x={i * 50 + shift} style={{ width: '46.5px' }} data-glide-on={key === on ? '' : undefined} />
      ))}
    </div>
  );
}

const parts = (container: HTMLElement) => ({
  track: container.querySelector<HTMLElement>('[data-testid=track]')!,
  thumb: container.querySelector<HTMLElement>('.glide-thumb')!,
});

const look = ({ style: { transform, width, transition } }: HTMLElement) => ({ transform, width, transition });

describe('useGlide', () => {
  it('places the mark on the selected item without a slide, at its exact width', () => {
    const { track, thumb } = parts(render(<Strip on="b" />).container);
    expect(track).toHaveAttribute('data-glide-ready');
    expect(look(thumb)).toMatchObject({ transform: 'translate(50px)', width: '46.5px', transition: 'none' });
  });

  it('slides to a new item, and the observer report that follows does not cut the slide', () => {
    const { container, rerender } = render(<Strip on="a" />);
    const { thumb } = parts(container);
    rerender(<Strip on="c" />);
    expect(look(thumb)).toMatchObject({ transform: 'translate(100px)', transition: '' });
    act(() => resized());
    rerender(<Strip on="c" />);
    expect(thumb.style.transition).toBe('');
  });

  it('snaps when the selected item moves on a render or a resize with the same key', () => {
    const { container, rerender } = render(<Strip on="a" />);
    const { thumb } = parts(container);
    rerender(<Strip on="b" />);
    rerender(<Strip on="b" shift={7} />);
    expect(look(thumb)).toMatchObject({ transform: 'translate(57px)', transition: 'none' });
    container.querySelector<HTMLElement>('[data-glide-on]')!.dataset.x = '80';
    act(() => resized());
    expect(look(thumb)).toMatchObject({ transform: 'translate(80px)', transition: 'none' });
  });

  it('never reaches past the end of the track, because offsetLeft rounds up', () => {
    const { container } = render(<Strip on="c" shift={1} />);
    expect(look(parts(container).thumb).transform).toBe('translate(100px)');
  });

  it('hides the mark while nothing is selected, and does not slide in after that', () => {
    const { container, rerender } = render(<Strip on="a" />);
    const { track, thumb } = parts(container);
    rerender(<Strip on={null} />);
    expect(track).not.toHaveAttribute('data-glide-ready');
    rerender(<Strip on="c" />);
    expect(track).toHaveAttribute('data-glide-ready');
    expect(look(thumb)).toMatchObject({ transform: 'translate(100px)', transition: 'none' });
  });

  it('places a strip that was drawn again, also when the item is where it was', () => {
    const { container, rerender } = render(<Strip on="b" thumbKey="1" />);
    rerender(<Strip on="b" thumbKey="2" />);
    expect(parts(container).thumb.style.transform).toBe('translate(50px)');
  });
});
