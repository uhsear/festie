import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// No React renderer in this node harness: state and refs live in arrays, and each render() is one call.
const h = vi.hoisted(() => ({ states: [] as unknown[], refs: [] as { current: unknown }[], s: 0, r: 0 }));
vi.mock('react', () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (initial: unknown) => (h.refs[h.r++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const i = h.s++;
    if (!(i in h.states)) h.states[i] = initial;
    return [h.states[i], (next: unknown) => void (h.states[i] = next)];
  },
}));

const { useInstantChoice: instantChoice } = await import('./useInstantChoice');

let value = 'fri';
let frames = new Map<number, () => void>();
let lastId = 0;
const commit = vi.fn((next: string) => void (value = next));
const render = () => {
  Object.assign(h, { s: 0, r: 0 });
  return instantChoice(value, commit);
};
const nextFrame = () => {
  const due = [...frames.values()];
  frames = new Map();
  due.forEach((run) => run());
};

beforeEach(() => {
  Object.assign(h, { states: [], refs: [] });
  value = 'fri';
  frames = new Map();
  commit.mockReset().mockImplementation((next) => void (value = next));
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (frames.set(++lastId, run), lastId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

describe('useInstantChoice', () => {
  it('shows the tapped option at once and commits it one frame later', () => {
    render().choose('sat');
    expect(render().shown).toBe('sat');
    expect(commit).not.toHaveBeenCalled();
    nextFrame();
    expect(commit).toHaveBeenCalledExactlyOnceWith('sat');
    expect(render().shown).toBe('sat');
  });

  it('commits only the last of six quick taps', () => {
    ['sat', 'sun', 'fri', 'sat', 'fri', 'sun'].forEach((day) => render().choose(day));
    expect(render().shown).toBe('sun');
    nextFrame();
    nextFrame();
    expect(commit).toHaveBeenCalledExactlyOnceWith('sun');
    expect(render().shown).toBe('sun');
  });

  it('goes back to value when the commit does not change it', () => {
    commit.mockImplementation(() => {});
    render().choose('sat');
    nextFrame();
    nextFrame();
    expect(render().shown).toBe('fri');
  });

  it('follows a change from outside, also after a tap', () => {
    render().choose('sat');
    nextFrame();
    nextFrame();
    value = 'sun';
    expect(render().shown).toBe('sun');
  });
});
