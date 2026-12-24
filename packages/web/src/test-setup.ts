/// <reference types="vitest/globals" />
import '@testing-library/jest-dom/vitest';
import type { toBeAccessible } from '@sa11y/vitest';

// Only the type lives here. Registering sa11y's `toBeAccessible()` matcher costs
// about a second of import time per test file, so the few files that call it add
// `import '@/test-a11y'` themselves. It gives fast, per-component structural a11y
// checks (roles/names/aria) and complements the slower real-browser axe gates
// (Storybook test-runner + e2e). jsdom can't do layout/contrast rules.

declare module 'vitest' {
  // Type parameter names and defaults must mirror vitest's own `Matchers<R, T>` declaration (TS2428).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- declaration merging requires R and T.
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
    toBeAccessible(config?: Parameters<typeof toBeAccessible>[1]): Promise<void>;
  }
}

// Stub matchMedia — jsdom doesn't implement it, but motion/react and some
// components query prefers-reduced-motion. Default: no preference.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Stub IntersectionObserver — used by lazy-loading components.
class MockIntersectionObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
Object.defineProperty(window, 'IntersectionObserver', {
  writable: true,
  configurable: true,
  value: MockIntersectionObserver,
});

// Stub ResizeObserver — used by Radix UI primitives.
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
Object.defineProperty(window, 'ResizeObserver', {
  writable: true,
  configurable: true,
  value: MockResizeObserver,
});

// Stub navigator.vibrate — used by useHaptics.
Object.defineProperty(navigator, 'vibrate', {
  writable: true,
  configurable: true,
  value: vi.fn(() => true),
});

// Stub Element.animate — jsdom doesn't implement it. A sheet unmounts when its exit glide finishes, so the stub finishes too.
Element.prototype.animate = (_frames, options) => {
  const animation = { onfinish: null as (() => void) | null, cancel: () => clearTimeout(timer) };
  const timer = setTimeout(() => animation.onfinish?.(), typeof options === 'object' ? Number(options.duration) : options);
  return animation as unknown as Animation;
};

// Stub Element.scrollTo — jsdom doesn't implement it. GridView/TimelineView
// auto-scroll to "now" on mount, which only fires when the wall clock falls
// within the mock festival's hours, so without this the grid test fails
// non-deterministically depending on the time of day it runs.
if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = vi.fn();
}
