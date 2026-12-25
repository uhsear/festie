import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MouseEvent } from 'react';
import { holdRow, useKeptPlace } from './useKeptPlace';
import { leavePage, pressTab, useScrollReset } from './useScrollReset';

describe('useScrollReset', () => {
  let rafCallbacks: FrameRequestCallback[];
  let rafIdCounter: number;
  let mainContent: HTMLDivElement;
  let parentScroller: HTMLDivElement;

  beforeEach(() => {
    rafCallbacks = [];
    rafIdCounter = 0;

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return ++rafIdCounter;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    // Set up DOM: a parent scroller containing #main-content
    parentScroller = document.createElement('div');
    mainContent = document.createElement('div');
    mainContent.id = 'main-content';
    parentScroller.appendChild(mainContent);
    document.body.appendChild(parentScroller);

    // Give them non-zero scrollTop to verify reset
    Object.defineProperty(mainContent, 'scrollTop', { writable: true, value: 200 });
    Object.defineProperty(parentScroller, 'scrollTop', { writable: true, value: 150 });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  // The hook skips the first mount (a fresh page is already at the top), so every case navigates once.
  function visit(path: string) {
    const hook = renderHook(({ path: p }) => useScrollReset(p), { initialProps: { path: '/start' } });
    hook.rerender({ path });
    return hook;
  }

  // Helper to flush queued rAF callbacks
  function flushRafs() {
    while (rafCallbacks.length > 0) {
      const cb = rafCallbacks.shift()!;
      cb(performance.now());
    }
  }

  it('resets scrollTop on main-content immediately', () => {
    visit('/page-a');

    expect(mainContent.scrollTop).toBe(0);
  });

  it('resets scrollTop on parent scroller when it has scrollTop > 0', () => {
    visit('/page-a');

    expect(parentScroller.scrollTop).toBe(0);
  });

  it('resets again via rAF callbacks (double-rAF strategy)', () => {
    visit('/page-a');

    // Simulate content re-scrolling after initial reset (lazy-loaded routes)
    mainContent.scrollTop = 100;
    parentScroller.scrollTop = 80;

    // Flush first rAF
    const cb1 = rafCallbacks.shift()!;
    cb1(performance.now());

    expect(mainContent.scrollTop).toBe(0);
    expect(parentScroller.scrollTop).toBe(0);

    // Second rAF should also reset
    mainContent.scrollTop = 50;
    const cb2 = rafCallbacks.shift()!;
    cb2(performance.now());

    expect(mainContent.scrollTop).toBe(0);
  });

  it('leaves scroll alone when the URL hash names an element on the page', () => {
    const target = document.createElement('div');
    target.id = 'danger';
    mainContent.appendChild(target);
    window.history.replaceState(null, '', '/account#danger');
    try {
      visit('/account');
      flushRafs();
      expect(mainContent.scrollTop).toBe(200);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('still resets when the hash names no element', () => {
    window.history.replaceState(null, '', '/account#missing');
    try {
      visit('/account');
      expect(mainContent.scrollTop).toBe(0);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('does nothing on the first mount, so the shell commit does not force a layout', () => {
    renderHook(({ path }) => useScrollReset(path), { initialProps: { path: '/page-a' } });

    expect(mainContent.scrollTop).toBe(200);
    expect(parentScroller.scrollTop).toBe(150);
    expect(rafCallbacks).toHaveLength(0);
  });

  it('re-runs when pathname changes', () => {
    const { rerender } = renderHook(({ path }) => useScrollReset(path), {
      initialProps: { path: '/page-a' },
    });

    mainContent.scrollTop = 300;
    parentScroller.scrollTop = 200;
    flushRafs();

    rerender({ path: '/page-b' });

    expect(mainContent.scrollTop).toBe(0);
    expect(parentScroller.scrollTop).toBe(0);
  });

  it('does not crash when #main-content is missing', () => {
    document.body.innerHTML = ''; // Remove all elements

    expect(() => {
      visit('/page-a');
    }).not.toThrow();
  });

  it('cancels rAF on cleanup (unmount)', () => {
    const { unmount } = visit('/page-a');

    unmount();
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
  });

  it('does not include parent in scroll list when its scrollTop is 0', () => {
    // Reset the DOM with a parent that has scrollTop = 0
    document.body.innerHTML = '';
    const parent = document.createElement('div');
    const child = document.createElement('div');
    child.id = 'main-content';
    parent.appendChild(child);
    document.body.appendChild(parent);

    // parent.scrollTop defaults to 0 so the hook should skip it.
    // We verify by checking that only main-content's scrollTop is reset,
    // and rAF callbacks don't touch the parent.
    Object.defineProperty(child, 'scrollTop', { writable: true, value: 100 });

    visit('/page-a');

    expect(child.scrollTop).toBe(0);
    // parent.scrollTop should remain 0 (never touched)
    expect(parent.scrollTop).toBe(0);
  });
});

describe('a return to a long list', () => {
  const TOP = 100;
  let scroller: HTMLElement;
  let resized: () => void;
  let heights: Record<string, number>;

  // `.main-content` scrolls around `#main-content`, as on the Lineup. Each row stands under the heights of those before it.
  function showList(ids: string[], height = 150) {
    document.body.innerHTML = `<div class="main-content" style="overflow-y: auto"><main id="main-content">${ids
      .map((id) => `<div data-place="${id}"></div>`)
      .join('')}</main></div>`;
    scroller = document.querySelector<HTMLElement>('.main-content')!;
    heights = Object.fromEntries(ids.map((id) => [id, height]));
    Object.defineProperty(scroller, 'clientHeight', { value: 600 });
    Object.defineProperty(scroller, 'scrollHeight', { get: () => Object.values(heights).reduce((sum, h) => sum + h, 0) });
    scroller.getBoundingClientRect = () => new DOMRect(0, TOP, 390, 600);
    for (const row of document.querySelectorAll<HTMLElement>('[data-place]')) {
      const above = ids.slice(0, ids.indexOf(row.dataset.place!));
      row.getBoundingClientRect = () =>
        new DOMRect(0, TOP - scroller.scrollTop + above.reduce((sum, id) => sum + heights[id]!, 0), 390, heights[row.dataset.place!]);
    }
  }

  const ids = Array.from({ length: 20 }, (_, i) => `s${i}`);
  const topOf = (id: string) => document.querySelector(`[data-place="${id}"]`)!.getBoundingClientRect().top - TOP;
  const press = (over: Partial<MouseEvent> = {}) => ({ button: 0, ...over }) as MouseEvent;
  const open = (path = '/cards') => renderHook(() => useKeptPlace(path)).result.current;

  /** Leaves the Lineup with `s4` cut by the top edge, 30 px of it hidden, and draws Picks. */
  function goToPicks() {
    window.history.replaceState(null, '', '/cards');
    showList(ids);
    scroller.scrollTop = 4 * 150 + 30;
    leavePage('/cards', { pathname: '/picks', hash: '' }, false);
    window.history.replaceState(null, '', '/picks');
    document.body.innerHTML = '<div class="main-content"><main id="main-content"></main></div>';
  }

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {
        resized = () => {};
      }
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('puts the same row at the same height after Back, also when the rows above it have another height', () => {
    goToPicks();
    leavePage('/picks', { pathname: '/cards', hash: '' }, true);
    showList(ids, 144);
    expect(open()).toBe('s4');
    expect(topOf('s4')).toBe(-30);
  });

  it('does the same after a press on the tab, and not after another link', () => {
    goToPicks();
    pressTab(press(), '/cards');
    leavePage('/picks', { pathname: '/cards', hash: '' }, false);
    showList(ids);
    expect(open()).toBe('s4');
    expect(topOf('s4')).toBe(-30);

    goToPicks();
    leavePage('/picks', { pathname: '/cards', hash: '' }, false);
    showList(ids);
    expect(open()).toBeUndefined();
    expect(scroller.scrollTop).toBe(0);
  });

  it('does not take a press that opens a new browser tab for a return', () => {
    goToPicks();
    pressTab(press({ ctrlKey: true }), '/cards');
    leavePage('/picks', { pathname: '/cards', hash: '' }, false);
    expect(open()).toBeUndefined();
  });

  it('leaves a hash link to the page', () => {
    goToPicks();
    leavePage('/picks', { pathname: '/cards', hash: 'x' }, true);
    expect(open()).toBeUndefined();
  });

  it('starts at the top when the list no longer has the row', () => {
    goToPicks();
    leavePage('/picks', { pathname: '/cards', hash: '' }, true);
    showList(['other-1', 'other-2', 'other-3', 'other-4', 'other-5']);
    scroller.scrollTop = 90;
    open();
    expect(scroller.scrollTop).toBe(0);
  });

  it('holds the row while the rows above it change height, until the user touches the page', () => {
    goToPicks();
    leavePage('/picks', { pathname: '/cards', hash: '' }, true);
    showList(ids);
    open();
    heights.s1 = 190;
    resized();
    expect(topOf('s4')).toBe(-30);

    window.dispatchEvent(new Event('pointerdown'));
    heights.s1 = 150;
    resized();
    expect(topOf('s4')).toBe(-70);
  });

  it('lets go when the page was scrolled in another way', () => {
    goToPicks();
    leavePage('/picks', { pathname: '/cards', hash: '' }, true);
    showList(ids);
    open();
    scroller.scrollTop = 1200;
    resized();
    expect(scroller.scrollTop).toBe(1200);
  });

  it('is not undone by the reset, at once or in its later frames', () => {
    goToPicks();
    const shell = renderHook(({ path }) => useScrollReset(path), { initialProps: { path: '/picks' } });
    leavePage('/picks', { pathname: '/cards', hash: '' }, true);
    showList(ids);
    scroller.scrollTop = 500;
    const frame = vi.spyOn(window, 'requestAnimationFrame');
    shell.rerender({ path: '/cards' });
    expect(scroller.scrollTop).toBe(500);
    expect(frame).not.toHaveBeenCalled();
    frame.mockRestore();
  });

  it('leaves the scroll to a page that holds a row, until the user touches the page or the row is gone', () => {
    const shell = renderHook(({ path }) => useScrollReset(path), { initialProps: { path: '/cards' } });
    const hold = () => {
      showList(ids);
      scroller.scrollTop = 500;
      holdRow(document.querySelector('[data-place="s4"]')!, scroller, 100);
    };
    hold();
    shell.rerender({ path: '/crew' });
    expect(scroller.scrollTop).toBe(500);

    window.dispatchEvent(new Event('pointerdown'));
    shell.rerender({ path: '/picks' });
    expect(scroller.scrollTop).toBe(0);

    hold();
    document.querySelector('[data-place="s4"]')!.remove();
    shell.rerender({ path: '/grid' });
    expect(scroller.scrollTop).toBe(0);
  });

  it.each([
    [false, 'smooth'],
    [true, 'auto'],
  ])('scrolls the page of the pressed tab to its top when it is already open (reduced motion %s: %s)', (matches, behavior) => {
    vi.stubGlobal('matchMedia', () => ({ matches }));
    window.history.replaceState(null, '', '/cards');
    showList(ids);
    scroller.scrollTop = 700;
    scroller.scrollTo = vi.fn() as never;
    pressTab(press(), '/picks');
    expect(scroller.scrollTo).not.toHaveBeenCalled();
    pressTab(press(), '/cards');
    expect(scroller.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior });
  });

  it('scrolls the box of the Grid to its top when the Grid is the open tab', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    window.history.replaceState(null, '', '/grid');
    document.body.innerHTML =
      '<main id="main-content"><div class="overflow-y-auto"><div class="overflow-auto" data-scroll-sentinel></div></div></main>';
    const grid = document.querySelector<HTMLElement>('[data-scroll-sentinel]')!;
    grid.scrollTop = 700;
    grid.scrollTo = vi.fn() as never;
    pressTab(press(), '/grid');
    expect(grid.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'smooth' });
  });
});
