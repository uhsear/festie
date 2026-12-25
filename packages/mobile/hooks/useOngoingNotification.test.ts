import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contrastRatio } from '@festie/shared/utils';

const h = vi.hoisted(() => ({
  slots: [] as { current?: unknown; deps?: unknown[]; cleanup?: void | (() => void) }[],
  cursor: 0,
  stale: false,
  platform: { OS: 'ios' },
  appState: new Set<(s: string) => void>(),
  festival: {} as Record<string, unknown>,
  auth: {} as { sessionChecked: boolean; user: object | null },
  native: {
    present: vi.fn(async () => {}),
    dismiss: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    channel: vi.fn(async () => {}),
    start: vi.fn(async (_content: { endsAt?: string | null }) => {}),
    end: vi.fn(async () => {}),
    snapshot: vi.fn(async () => {}),
    clear: vi.fn(async (_signedOut?: boolean) => {}),
  },
}));

// No React renderer in this node harness: hook state lives in slots, and memos and effects rerun only when their deps change.
vi.mock('react', () => {
  const slot = () => (h.slots[h.cursor++] ??= {});
  const changed = (s: { deps?: unknown[] }, deps: unknown[]) => {
    const same = s.deps?.every((d, i) => Object.is(d, deps[i]));
    s.deps = deps;
    return !same;
  };
  return {
    useRef: (initial: unknown) => {
      const s = slot();
      if (!('current' in s)) s.current = initial;
      return s;
    },
    useState: (init: () => unknown) => {
      const s = slot();
      if (!('current' in s)) s.current = init();
      return [s.current, (v: unknown) => { s.current = v; h.stale = true; }];
    },
    useMemo: (fn: () => unknown, deps: unknown[]) => {
      const s = slot();
      if (changed(s, deps)) s.current = fn();
      return s.current;
    },
    useEffect: (fn: () => void | (() => void), deps: unknown[]) => {
      const s = slot();
      if (!changed(s, deps)) return;
      s.cleanup?.();
      s.cleanup = fn();
    },
  };
});
vi.mock('react-native', () => ({
  Platform: h.platform,
  AppState: {
    addEventListener: (_type: string, fn: (s: string) => void) => {
      h.appState.add(fn);
      return { remove: () => h.appState.delete(fn) };
    },
  },
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { LOW: 2 },
  AndroidNotificationPriority: { LOW: 'low' },
  scheduleNotificationAsync: h.native.present,
  dismissNotificationAsync: h.native.dismiss,
  cancelScheduledNotificationAsync: h.native.cancel,
  setNotificationChannelAsync: h.native.channel,
}));
vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));
vi.mock('../lib/liveActivity', () => ({
  startOrUpdateLiveActivity: h.native.start,
  endLiveActivity: h.native.end,
  updateWidgetSnapshot: h.native.snapshot,
  clearWidgetSnapshot: h.native.clear,
}));
vi.mock('@festie/shared/stores', () => ({
  useFestivalDataStore: (sel: (s: unknown) => unknown) => sel(h.festival),
  useCrewStore: (sel: (s: unknown) => unknown) => sel(crew),
  useAuthStore: (sel: (s: unknown) => unknown) => sel(h.auth),
}));
const crew = { meetingPoints: [], _cachedAt: null };

const { useOngoingNotification: runHook } = await import('./useOngoingNotification');

const render = async (enabled = true) => {
  do {
    h.stale = false;
    h.cursor = 0;
    runHook(enabled);
    await vi.advanceTimersByTimeAsync(0);
  } while (h.stale);
};
const minutes = async (n: number) => {
  for (let i = 0; i < n; i++) {
    await vi.advanceTimersByTimeAsync(60_000);
    await render();
  }
};
const foreground = async () => {
  await vi.advanceTimersByTimeAsync(1000);
  h.appState.forEach((fn) => fn('active'));
  await render();
};
/** Native calls since the last look. */
const calls = () => {
  const out = Object.fromEntries(Object.entries(h.native).filter(([, fn]) => fn.mock.calls.length).map(([k, fn]) => [k, fn.mock.calls.length]));
  Object.values(h.native).forEach((fn) => fn.mockClear());
  return out;
};

const DURING = Date.UTC(2027, 0, 10, 16, 1);
const BEFORE = Date.UTC(2027, 0, 9, 6);
const mount = (os: 'ios' | 'android', now: number) => {
  h.platform.OS = os;
  vi.setSystemTime(now);
};

beforeEach(() => {
  vi.useFakeTimers();
  calls();
  h.slots.length = 0;
  h.appState.clear();
  h.auth = { sessionChecked: true, user: {} };
  h.festival = {
    currentFestival: { id: 'f', timeZone: 'UTC' },
    days: [{ id: 'd', dayIndex: 0, date: '2027-01-10' }],
    stages: [{ id: 'm', name: 'Main' }],
    sets: [{ id: 's', artist: 'A', dayIndex: 0, stageId: 'm', startTime: '16:00', endTime: '18:00' }],
    currentProfile: { picks: { s: 'must' } },
  };
});
afterEach(() => vi.useRealTimers());

describe('useOngoingNotification native calls', () => {
  it('iOS: one start for a set, none while nothing changes, one more per foreground return', async () => {
    mount('ios', DURING);
    await render();
    expect(JSON.stringify(h.native.start.mock.lastCall)).toContain('A · Main');
    expect(calls()).toEqual({ start: 1, snapshot: 1 });
    await minutes(10);
    expect(calls()).toEqual({});
    await foreground();
    expect(calls()).toEqual({ start: 1, snapshot: 1 });
  });

  it('iOS: sends the facts of the card one by one, with a stage colour that shows on black', async () => {
    mount('ios', DURING);
    h.festival = { ...h.festival, stages: [{ id: 'm', name: 'Main', color: '#000000' }] };
    await render();
    const sent = h.native.start.mock.lastCall![0] as Record<string, unknown>;
    expect(sent).toMatchObject({ kind: 'now', name: 'A', stage: 'Main', time: 'until 6 PM', note: '' });
    expect(contrastRatio(sent.stageColor as string, '#000000')).toBeGreaterThanOrEqual(3);
    calls();
    h.festival = { ...h.festival, stages: [{ id: 'm', name: 'Main', color: '#ff8800' }] };
    await render();
    expect((h.native.start.mock.lastCall![0] as Record<string, unknown>).stageColor).toBe('#ff8800');
    expect(calls()).toEqual({ start: 1, snapshot: 1 });
  });

  it('iOS: asks to sign in only after the session check found nobody', async () => {
    mount('ios', BEFORE);
    h.auth = { sessionChecked: false, user: null };
    await render(false);
    expect(h.native.clear.mock.lastCall).toEqual([false]);
    h.auth = { sessionChecked: true, user: null };
    await render(false);
    expect(h.native.clear.mock.lastCall).toEqual([true]);
    expect(calls()).toEqual({ end: 2, clear: 2 });
    await minutes(3);
    expect(calls()).toEqual({});
  });

  it('iOS: updates when only the end time changes', async () => {
    mount('ios', DURING);
    await render();
    calls();
    h.festival = { ...h.festival, sets: [{ ...(h.festival.sets as object[])[0], endTime: '19:00' }] };
    await render();
    expect(h.native.start.mock.lastCall![0].endsAt).toBe('2027-01-10T19:00:00.000Z');
    expect(calls()).toEqual({ start: 1, snapshot: 1 });
  });

  it('iOS: clears once after a relaunch outside the festival, then stays quiet', async () => {
    mount('ios', BEFORE);
    await render();
    expect(calls()).toEqual({ end: 1, clear: 1 });
    await minutes(10);
    expect(calls()).toEqual({});
  });

  it('Android: clears a stale card once after a relaunch, then stays quiet', async () => {
    mount('android', BEFORE);
    await render();
    expect(calls()).toEqual({ dismiss: 1, cancel: 1 });
    await minutes(10);
    expect(calls()).toEqual({});
  });

  it('Android: posts once per text, and a foreground return does not bring back a swiped card', async () => {
    mount('android', DURING);
    await render();
    expect(calls()).toEqual({ channel: 1, present: 1 });
    await minutes(10);
    await foreground();
    expect(calls()).toEqual({});
    await render(false);
    expect(calls()).toEqual({ dismiss: 1, cancel: 1 });
  });

  it('Android: turning off while the card is being posted still removes it', async () => {
    mount('android', DURING);
    await render(false);
    calls();
    let posted!: () => void;
    h.native.present.mockImplementationOnce(() => new Promise<void>((done) => { posted = done; }));
    await render();
    await render(false);
    posted();
    await render(false);
    expect(calls()).toEqual({ channel: 1, present: 1, dismiss: 1, cancel: 1 });
  });

  it('Android: a failed post is tried again on the next tick', async () => {
    mount('android', DURING);
    h.native.present.mockRejectedValueOnce(new Error('native'));
    await render();
    await minutes(1);
    expect(calls()).toEqual({ channel: 2, present: 2 });
  });
});
