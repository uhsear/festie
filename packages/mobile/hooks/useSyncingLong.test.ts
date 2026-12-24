import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// No renderer here: one state slot, and the effect runs again only when its dependency changes.
const react = vi.hoisted(() => ({ state: false, dep: undefined as unknown, cleanup: undefined as void | (() => void) }));
vi.mock('react', () => ({
  useState: () => [react.state, (v: boolean) => (react.state = v)],
  useEffect: (fn: () => void | (() => void), [dep]: unknown[]) => {
    if (dep === react.dep) return;
    react.dep = dep;
    react.cleanup?.();
    react.cleanup = fn();
  },
}));

const { useSyncingLong } = await import('./useSyncingLong');

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useSyncingLong', () => {
  it('turns true after 2 s of continuous syncing and starts over after a break', () => {
    expect(useSyncingLong(true)).toBe(false);
    vi.advanceTimersByTime(1999);
    expect(useSyncingLong(true)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(useSyncingLong(true)).toBe(true);
    expect(useSyncingLong(false)).toBe(false);
    expect(useSyncingLong(true)).toBe(false);
    vi.advanceTimersByTime(1500);
    useSyncingLong(false);
    useSyncingLong(true);
    vi.advanceTimersByTime(1500);
    expect(useSyncingLong(true)).toBe(false);
  });
});
