import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationRequestInput } from 'expo-notifications';

const h = vi.hoisted(() => ({
  slots: [] as { current?: unknown; deps?: unknown[]; cleanup?: void | (() => void) }[],
  cursor: 0,
  appState: new Set<(s: string) => void>(),
  onPhone: new Map<string, NotificationRequestInput>(),
  schedule: vi.fn(),
  cancel: vi.fn(),
  report: vi.fn(),
  loadPrefs: vi.fn(async () => {}),
  auth: { user: { id: 'u1' } as { id: string } | null },
  festival: {} as Record<string, unknown>,
  prefs: { setReminders: true, mustSeeReminderMinutes: null as number | null },
}));

// No React renderer in this node harness: refs and effects live in slots, and an effect reruns only when its deps change.
vi.mock('react', () => {
  const slot = () => (h.slots[h.cursor++] ??= {});
  return {
    useRef: (initial: unknown) => {
      const s = slot();
      if (!('current' in s)) s.current = initial;
      return s;
    },
    useCallback: (fn: unknown) => (slot().current ??= fn),
    useEffect: (fn: () => void | (() => void), deps: unknown[]) => {
      const s = slot();
      if (s.deps?.every((d, i) => Object.is(d, deps[i]))) return;
      s.cleanup?.();
      s.deps = deps;
      s.cleanup = fn();
    },
  };
});
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_type: string, fn: (s: string) => void) => {
      h.appState.add(fn);
      return { remove: () => h.appState.delete(fn) };
    },
  },
}));
vi.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationCategoryAsync: async () => {},
  getPermissionsAsync: async () => ({ status: 'granted' }),
  getAllScheduledNotificationsAsync: async () => [...h.onPhone.keys()].map((identifier) => ({ identifier })),
  scheduleNotificationAsync: h.schedule,
  cancelScheduledNotificationAsync: h.cancel,
}));
vi.mock('@sentry/react-native', () => ({ captureException: vi.fn() }));
vi.mock('./useMobilePush', () => ({ reportLocalRemindersFestival: h.report }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(h.auth),
  useFestivalDataStore: (sel: (s: unknown) => unknown) => sel(h.festival),
  useNotificationPrefsStore: (sel: (s: unknown) => unknown) => sel({ prefs: h.prefs, loadPrefs: h.loadPrefs }),
}));

const { useLocalReminders: runHook } = await import('./useLocalReminders');

const flush = () => vi.advanceTimersByTimeAsync(0);
const render = async (festival: Record<string, unknown> = {}, prefs: Partial<typeof h.prefs> = {}) => {
  Object.assign(h.festival, festival);
  h.prefs = { ...h.prefs, ...prefs };
  h.cursor = 0;
  runHook();
  await flush();
};
const profile = (reminders: Record<string, number>, picks: Record<string, string> = {}) => ({ currentProfile: { reminders, picks } });
const set = (id: string, startTime: string) => ({ id, artist: id, dayIndex: 0, stageId: 'm', stageName: 'Main', startTime, endTime: '' });
const store = async (r: NotificationRequestInput) => void h.onPhone.set(r.identifier!, r);
const fireAt = (id: string) => ((h.onPhone.get(`festie-reminder-${id}`)!.trigger as { date: Date }).date).toISOString().slice(11, 16);

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 10, 12) });
  vi.clearAllMocks();
  h.slots.length = 0;
  h.appState.clear();
  h.onPhone.clear();
  h.schedule.mockImplementation(store);
  h.cancel.mockImplementation(async (id: string) => void h.onPhone.delete(id));
  h.prefs = { setReminders: true, mustSeeReminderMinutes: null };
  await render({
    currentFestival: { id: 'f', timeZone: 'UTC' },
    days: [{ id: 'd', dayIndex: 0, date: '2027-01-10' }],
    sets: [set('a', '16:00'), set('b', '17:00'), set('c', '18:00')],
    ...profile({ a: 15, b: 15 }),
  });
  expect(h.schedule).toHaveBeenCalledTimes(2);
  h.schedule.mockClear();
  h.report.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('useLocalReminders native calls', () => {
  it('makes none for an unrelated pick or a foreground return, and still reports coverage', async () => {
    await render(profile({ a: 15, b: 15 }, { c: 'maybe' }));
    h.appState.forEach((fn) => fn('active'));
    await flush();
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.report.mock.calls).toEqual([['f', null], ['f', null]]);
  });

  it('reschedules only the reminder whose lead changed', async () => {
    await render(profile({ a: 15, b: 30 }));
    expect(h.schedule).toHaveBeenCalledTimes(1);
    expect([fireAt('a'), fireAt('b')]).toEqual(['15:45', '16:30']);
  });

  it('reschedules when the text changes at the same time', async () => {
    await render({ sets: [{ ...set('a', '16:00'), stageName: 'Tent' }, set('b', '17:00')] });
    expect(h.schedule).toHaveBeenCalledTimes(1);
    expect(h.onPhone.get('festie-reminder-a')!.content.body).toBe('4:00 PM at Tent');
  });

  it('puts back a reminder the phone no longer holds', async () => {
    h.onPhone.delete('festie-reminder-a');
    await render(profile({ a: 15, b: 15 }, { c: 'maybe' }));
    expect(h.schedule).toHaveBeenCalledTimes(1);
    expect(h.onPhone.has('festie-reminder-a')).toBe(true);
  });

  it('retries a failed schedule and reports no coverage until it succeeds', async () => {
    h.schedule.mockRejectedValueOnce(new Error('native'));
    await render(profile({ a: 30, b: 15 }));
    expect(h.report).toHaveBeenLastCalledWith(null, null);
    await render(profile({ a: 30, b: 15 }, { c: 'maybe' }));
    expect(h.schedule).toHaveBeenCalledTimes(2);
    expect(fireAt('a')).toBe('15:30');
    expect(h.report).toHaveBeenLastCalledWith('f', null);
  });

  it('ends on the last lead when it changes A, B, A while the native calls are still running', async () => {
    const pending: (() => void)[] = [];
    h.schedule.mockImplementation((r: NotificationRequestInput) => new Promise<void>((done) => pending.push(() => void store(r).then(done))));
    await render(profile({ a: 30, b: 15 }));
    await render(profile({ a: 60, b: 15 }));
    pending.shift()!(); // the first call finishes while the second is still out
    await flush();
    await render(profile({ a: 30, b: 15 }));
    pending.forEach((finish) => finish());
    await flush();
    expect(fireAt('a')).toBe('15:30');
  });

  it('schedules again after a cancel and after set reminders were off', async () => {
    await render(profile({ a: 15 }));
    expect([...h.onPhone.keys()]).toEqual(['festie-reminder-a']);
    await render(profile({ a: 15, b: 15 }));
    expect(h.schedule).toHaveBeenCalledTimes(1);
    await render({}, { setReminders: false });
    expect(h.onPhone.size).toBe(0);
    await render({}, { setReminders: true });
    expect(h.onPhone.size).toBe(2);
  });

  it('turns the server push back on when set reminders are off', async () => {
    await render({}, { setReminders: false });
    expect(h.report).toHaveBeenLastCalledWith(null);
  });

  it('does not report off after set reminders are back on while the cancel was still running', async () => {
    const pending: (() => void)[] = [];
    h.cancel.mockImplementation(() => new Promise<void>((done) => pending.push(done)));
    await render({}, { setReminders: false });
    await render({}, { setReminders: true });
    pending.forEach((finish) => finish());
    await flush();
    expect(h.report.mock.calls).toEqual([['f', null]]);
  });

  it('asks for the notification settings only once someone is signed in', async () => {
    h.auth.user = null;
    h.loadPrefs.mockClear();
    await render();
    expect(h.loadPrefs).not.toHaveBeenCalled();
    h.auth.user = { id: 'u1' };
    await render();
    expect(h.loadPrefs).toHaveBeenCalledOnce();
  });
});
