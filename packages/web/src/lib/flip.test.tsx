import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { popPick } from './flip';

const animate = vi.fn();
const rect = (x: number, y: number) => new DOMRect(x, y, 80, 44);

function chipAt(x: number, y: number) {
  const el = document.createElement('button');
  el.animate = animate;
  el.getBoundingClientRect = () => rect(x, y);
  return el;
}

const played = (property: 'scale' | 'translate') => animate.mock.calls.map(([frames]) => frames[property]).filter(Boolean);

describe('popPick', () => {
  beforeEach(() => animate.mockClear());
  afterEach(() => vi.restoreAllMocks());

  it('pops in place at 1.12 without a rect to come from', () => {
    popPick(chipAt(40, 100));
    expect(played('translate')).toEqual([]);
    expect(played('scale')[0]!.slice(1)).toEqual(['1.12', '1']);
  });

  it('slides home from the pressed button on both axes, with a smaller pop', () => {
    popPick(chipAt(40, 120), rect(220, 100));
    expect(played('translate')).toEqual([['180px -20px', '0px 0px']]);
    expect(played('scale')[0]!.slice(1)).toEqual(['1.06', '1']);
  });

  it('pops in place when the pressed button was where the control is', () => {
    popPick(chipAt(40, 100), rect(41, 102));
    expect(played('translate')).toEqual([]);
    expect(played('scale')[0]!.slice(1)).toEqual(['1.12', '1']);
  });

  it.each([-200, window.innerHeight + 10])('skips the travel from a rect that is off the screen (y %i)', (y) => {
    popPick(chipAt(40, 100), rect(220, y));
    expect(played('translate')).toEqual([]);
  });

  it('does nothing under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    popPick(chipAt(40, 100), rect(220, 100));
    expect(animate).not.toHaveBeenCalled();
  });
});
