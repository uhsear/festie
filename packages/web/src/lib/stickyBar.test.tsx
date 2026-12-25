import { afterEach, describe, expect, it, vi } from 'vitest';
import { stickyBarRef } from './stickyBar';

const published = () => document.documentElement.style.getPropertyValue('--sticky-bar-h');

afterEach(() => vi.unstubAllGlobals());

describe('stickyBarRef', () => {
  it('publishes the height of a docked bar, 0 for one that does not dock, and cleans up', () => {
    let resize = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const bar = document.body.appendChild(document.createElement('div'));
    Object.defineProperty(bar, 'offsetHeight', { value: 72 });
    bar.style.position = 'sticky';
    const cleanup = stickyBarRef(bar);
    resize();
    expect(published()).toBe('72px');
    bar.style.position = 'static';
    resize();
    expect(published()).toBe('0px');
    cleanup?.();
    expect(published()).toBe('');
    bar.remove();
  });
});
