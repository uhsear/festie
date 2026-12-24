import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// No renderer here: an effect runs again, after its cleanup, only when one of its dependencies changes.
const h = vi.hoisted(() => ({ effects: [] as { deps: unknown[]; stop: void | (() => void) }[], e: 0 }));
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useState: (make: () => unknown) => [make()],
  useEffect: (run: () => void | (() => void), deps: unknown[]) => {
    const i = h.e++;
    const last = h.effects[i];
    if (last && deps.every((d, n) => d === last.deps[n])) return;
    last?.stop?.();
    h.effects[i] = { deps, stop: run() };
  },
}));
vi.mock('react-native', () => ({
  Animated: {
    Value: class {
      setValue() {}
    },
  },
  Easing: { bezier: () => undefined },
}));
vi.mock('./useNow', () => ({}));
vi.mock('./useReduceMotion', () => ({ useReduceMotion: () => true }));

const { useFirstShow: firstShow } = await import('./useNowIndicator');

const onLate = vi.fn();
const render = (hidden: boolean) => {
  h.e = 0;
  firstShow(hidden, onLate);
};

beforeEach(() => {
  h.effects = [];
  onLate.mockClear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('useFirstShow', () => {
  it('ends the wait after 250 ms, also when the page renders again meanwhile', () => {
    render(true);
    vi.advanceTimersByTime(200);
    render(true);
    vi.advanceTimersByTime(49);
    expect(onLate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLate).toHaveBeenCalledTimes(1);
  });

  it('has nothing to end once the page is on show', () => {
    render(true);
    vi.advanceTimersByTime(100);
    render(false);
    vi.advanceTimersByTime(1000);
    expect(onLate).not.toHaveBeenCalled();
  });

  it('does not run after the page is gone', () => {
    render(true);
    h.effects.forEach(({ stop }) => stop?.());
    vi.advanceTimersByTime(1000);
    expect(onLate).not.toHaveBeenCalled();
  });
});
