import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startForegroundPoll } from './foregroundPoll';

type Listener = (state: string) => void;
const rn = vi.hoisted(() => ({
  currentState: 'active',
  listeners: new Set<Listener>(),
  removed: 0,
}));

// `react-native` does not parse under this package's node vitest environment, so mock the one import.
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return rn.currentState;
    },
    addEventListener: (_type: string, listener: Listener) => {
      rn.listeners.add(listener);
      return {
        remove: () => {
          rn.listeners.delete(listener);
          rn.removed += 1;
        },
      };
    },
  },
}));

const emit = (state: string) => rn.listeners.forEach((l) => l(state));

describe('startForegroundPoll', () => {
  beforeEach(() => {
    rn.currentState = 'active';
    rn.listeners.clear();
    rn.removed = 0;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once at start, then on every interval while active', () => {
    const run = vi.fn();
    startForegroundPoll(run, 30_000);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(90_000);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('stops polling in the background and catches up once on return', () => {
    const run = vi.fn();
    startForegroundPoll(run, 30_000);
    emit('background');
    vi.advanceTimersByTime(300_000);
    expect(run).toHaveBeenCalledTimes(1);
    emit('active');
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(30_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('does not fetch or poll when it starts in the background', () => {
    rn.currentState = 'background';
    const run = vi.fn();
    startForegroundPoll(run, 30_000);
    vi.advanceTimersByTime(120_000);
    expect(run).not.toHaveBeenCalled();
    emit('active');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not stack timers when active fires twice', () => {
    const run = vi.fn();
    startForegroundPoll(run, 30_000);
    emit('active');
    emit('active');
    vi.advanceTimersByTime(30_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stops the timer and removes the listener on cleanup', () => {
    const run = vi.fn();
    const stop = startForegroundPoll(run, 30_000);
    stop();
    vi.advanceTimersByTime(120_000);
    emit('active');
    expect(run).toHaveBeenCalledTimes(1);
    expect(rn.removed).toBe(1);
  });
});
