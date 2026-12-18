import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useThemeSync } from './theme';

// Saved entry present: the first-visit default is covered in theme.firstVisit.test.ts.
vi.hoisted(() => localStorage.setItem('festie-ui-theme-v1', '{}'));

type Listener = () => void;

function stubMatchMedia(initialLight: boolean) {
  const mq = {
    matches: initialLight,
    listeners: new Set<Listener>(),
    addEventListener: (_: string, l: Listener) => mq.listeners.add(l),
    removeEventListener: (_: string, l: Listener) => mq.listeners.delete(l),
  };
  vi.stubGlobal('matchMedia', () => mq);
  return mq;
}

beforeEach(() => {
  useUIStore.setState({ theme: 'stage', followSystemTheme: false });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useThemeSync with Match system', () => {
  it('follows the OS scheme now and on change', () => {
    const mq = stubMatchMedia(true);
    useUIStore.setState({ followSystemTheme: true });
    const { unmount } = renderHook(() => useThemeSync());
    expect(useUIStore.getState().theme).toBe('daylight');

    mq.matches = false;
    mq.listeners.forEach((l) => l());
    expect(useUIStore.getState().theme).toBe('stage');

    unmount();
    expect(mq.listeners.size).toBe(0);
  });

  it('ignores the OS scheme when not following', () => {
    stubMatchMedia(true);
    renderHook(() => useThemeSync());
    expect(useUIStore.getState().theme).toBe('stage');
  });
});

describe('iOS status bar style', () => {
  it('uses default in Daylight and black-translucent in Stage', () => {
    document.head.insertAdjacentHTML(
      'beforeend',
      '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
    );
    const meta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')!;
    useUIStore.setState({ theme: 'daylight' });
    const { unmount } = renderHook(() => useThemeSync());
    expect(meta.getAttribute('content')).toBe('default');
    act(() => useUIStore.setState({ theme: 'stage' }));
    expect(meta.getAttribute('content')).toBe('black-translucent');
    unmount();
    meta.remove();
  });
});

describe('theme flip class', () => {
  beforeEach(() => {
    // Earlier tests flip the theme, and their pending frames have not run yet.
    document.documentElement.className = '';
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.className = '';
    delete document.documentElement.dataset.theme;
  });

  it('holds transitions off for two frames of a flip, and not on the first apply', () => {
    vi.useFakeTimers();
    const root = document.documentElement;
    const { unmount } = renderHook(() => useThemeSync());
    expect(root.classList.contains('theme-flip')).toBe(false);

    act(() => useUIStore.setState({ theme: 'daylight' }));
    expect(root.dataset.theme).toBe('daylight');
    expect(root.classList.contains('theme-flip')).toBe(true);

    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(root.classList.contains('theme-flip')).toBe(false);
    unmount();
  });
});
