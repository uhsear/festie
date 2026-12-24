import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlideOnChange, glideStack, popPick } from './flip';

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

describe('glideStack', () => {
  // Items of 78 px with an 8 px gap, as the browser lays them out in a column.
  function stackOf(...items: HTMLElement[]) {
    const stack = document.createElement('div');
    stack.append(...items);
    Object.defineProperty(stack, 'offsetHeight', { value: items.length * 86 - 8 });
    items.forEach((item, i) => Object.defineProperty(item, 'offsetTop', { value: i * 86, configurable: true }));
    return stack;
  }
  const item = () => Object.assign(document.createElement('div'), { animate });

  beforeEach(() => {
    animate.mockClear();
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
  });
  afterEach(() => vi.restoreAllMocks());

  it('glides an item up from its old place when a new one lands under it, and leaves the new one alone', () => {
    const seen = new WeakMap<Element, number>();
    const [old, added] = [item(), item()];
    glideStack(stackOf(old), seen);
    expect(animate).not.toHaveBeenCalled();
    glideStack(stackOf(old, added), seen);
    expect(animate).toHaveBeenCalledOnce();
    expect(animate.mock.contexts[0]).toBe(old);
    expect(animate).toHaveBeenCalledWith(
      expect.objectContaining({ translate: ['0px 86px', '0px 0px'] }),
      expect.objectContaining({ composite: 'add' }),
    );
  });

  it('glides down when the item under it goes, and not when the one above goes', () => {
    const seen = new WeakMap<Element, number>();
    const [top, bottom] = [item(), item()];
    glideStack(stackOf(top, bottom), seen);
    glideStack(stackOf(bottom), seen);
    expect(animate).not.toHaveBeenCalled();
    glideStack(stackOf(top, bottom), seen);
    glideStack(stackOf(top), seen);
    expect(played('translate')).toEqual([['0px -86px', '0px 0px']]);
  });

  it('snaps under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const seen = new WeakMap<Element, number>();
    const old = item();
    glideStack(stackOf(old), seen);
    glideStack(stackOf(old, item()), seen);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('GlideOnChange', () => {
  // A column of 100 px rows with a marked section under it. `scrollTop` is how far the page has scrolled.
  let scrollTop = () => 0;
  const Column = ({ rows }: { rows: string[] }) => (
    <>
      <GlideOnChange ids={rows} />
      <ul>
        {rows.map((id) => (
          <li key={id} data-flip data-testid={id} />
        ))}
      </ul>
      <section data-flip data-testid="after">
        <p data-flip data-testid="inside" />
      </section>
    </>
  );
  const moves = () =>
    animate.mock.calls.map(([frames], i) => [
      (animate.mock.contexts[i] as HTMLElement).dataset.testid,
      frames.translate?.[0] ?? `opacity ${frames.opacity.join('-')}`,
    ]);

  beforeEach(() => {
    scrollTop = () => 0;
    animate.mockClear();
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
    Element.prototype.animate = animate;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const rows = [...document.querySelectorAll('li')];
      const at = rows.indexOf(this as HTMLLIElement);
      return new DOMRect(0, (at < 0 ? rows.length : at) * 100 - scrollTop(), 300, 90);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(Element.prototype, 'animate');
  });

  it('closes the gap behind a removed row, and a row inside a section that moves is not moved twice', () => {
    const { rerender } = render(<Column rows={['a', 'b', 'c']} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<Column rows={['b', 'c']} />);
    expect(moves()).toEqual([
      ['b', '0px 100px'],
      ['c', '0px 100px'],
      ['after', '0px 100px'],
    ]);
    expect(animate).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ duration: 200, composite: 'add' }),
    );
  });

  it('opens the gap again and fades the restored row in', () => {
    const { rerender } = render(<Column rows={['b']} />);
    rerender(<Column rows={['a', 'b']} />);
    expect(moves()).toEqual([
      ['a', 'opacity 0-1'],
      ['b', '0px -100px'],
      ['after', '0px -100px'],
    ]);
  });

  it('counts a page that scrolls back because it got shorter', () => {
    // The browser lowers the scroll position in the same layout that loses the row.
    scrollTop = () => (document.querySelectorAll('li').length < 3 ? 100 : 200);
    const { rerender } = render(<Column rows={['a', 'b', 'c']} />);
    rerender(<Column rows={['a', 'b']} />);
    // The first row stays above the window, and the section keeps its place on the screen.
    expect(moves()).toEqual([['b', '0px -100px']]);
  });

  it('snaps when the same rows render again, when more than five change, and off the screen', () => {
    const { rerender } = render(<Column rows={['a', 'b']} />);
    rerender(<Column rows={['a', 'b']} />);
    rerender(<Column rows={['a', 'b', '1', '2', '3', '4', '5', '6']} />);
    scrollTop = () => 5000;
    rerender(<Column rows={['b', '1', '2', '3', '4', '5', '6']} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it('only fades the new row under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { rerender } = render(<Column rows={['b']} />);
    rerender(<Column rows={['a', 'b']} />);
    expect(moves()).toEqual([['a', 'opacity 0-1']]);
  });
});
