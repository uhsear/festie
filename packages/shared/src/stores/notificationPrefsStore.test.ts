import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createJSONStorage } from 'zustand/middleware';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), put: vi.fn() },
}));

import { api } from '../services/api';
import type { User } from '../types';
import { useAuthStore } from './authStore';
import { useNotificationPrefsStore, DEFAULT_NOTIFICATION_PREFS } from './notificationPrefsStore';
import { resetAllStores } from './resetStores';

const mockApi = api as unknown as { get: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn> };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('notificationPrefsStore', () => {
  beforeEach(() => {
    useNotificationPrefsStore.setState({
      prefs: DEFAULT_NOTIFICATION_PREFS,
      loaded: false,
      isLoading: false,
      error: null,
    });
    mockApi.get.mockReset();
    mockApi.put.mockReset();
  });

  it('normalizes 0/1 ints to booleans on load and keeps DND strings', async () => {
    mockApi.get.mockResolvedValue({
      crewUpdates: 1,
      setReminders: 0,
      scheduleChanges: 1,
      dndStart: '23:00',
      dndEnd: '08:00',
    });
    await useNotificationPrefsStore.getState().loadPrefs();
    const p = useNotificationPrefsStore.getState().prefs;
    expect(p.crewUpdates).toBe(true);
    expect(p.setReminders).toBe(false);
    expect(p.scheduleChanges).toBe(true);
    expect(p.dndStart).toBe('23:00');
    expect(p.dndEnd).toBe('08:00');
    expect(useNotificationPrefsStore.getState().loaded).toBe(true);
  });

  it('defaults missing toggles to true', async () => {
    mockApi.get.mockResolvedValue({});
    await useNotificationPrefsStore.getState().loadPrefs();
    const p = useNotificationPrefsStore.getState().prefs;
    expect(p.crewUpdates).toBe(true);
    expect(p.dndStart).toBeNull();
  });

  it('applies updatePrefs optimistically and PUTs the patch', async () => {
    mockApi.put.mockResolvedValue({});
    await useNotificationPrefsStore.getState().updatePrefs({ setReminders: false });
    expect(useNotificationPrefsStore.getState().prefs.setReminders).toBe(false);
    expect(mockApi.put).toHaveBeenCalledWith('/notifications/prefs', { setReminders: false });
  });

  it('rolls back on update failure', async () => {
    mockApi.put.mockRejectedValue(new Error('network down'));
    const before = useNotificationPrefsStore.getState().prefs.crewUpdates;
    await expect(useNotificationPrefsStore.getState().updatePrefs({ crewUpdates: !before })).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs.crewUpdates).toBe(before);
    expect(useNotificationPrefsStore.getState().error).toBeTruthy();
  });

  it('a failed save keeps another switch that saved while it was out', async () => {
    const first = deferred<unknown>();
    mockApi.put.mockReturnValueOnce(first.promise).mockResolvedValueOnce({});
    const { updatePrefs } = useNotificationPrefsStore.getState();
    const failing = updatePrefs({ crewUpdates: false });
    await updatePrefs({ setReminders: false });
    first.reject(new Error('429'));
    await expect(failing).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs).toMatchObject({ crewUpdates: true, setReminders: false });
  });

  it('a failed save does not undo a newer change of the same switch', async () => {
    const first = deferred<unknown>();
    mockApi.put.mockReturnValueOnce(first.promise).mockResolvedValueOnce({});
    const { updatePrefs } = useNotificationPrefsStore.getState();
    const failing = updatePrefs({ mustSeeReminderMinutes: 15 });
    await updatePrefs({ mustSeeReminderMinutes: 30 });
    first.reject(new Error('429'));
    await expect(failing).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs.mustSeeReminderMinutes).toBe(30);
  });

  it.each([
    ['a switch', { setReminders: false }, { setReminders: true }],
    ['the must-see lead', { mustSeeReminderMinutes: 15 }, { mustSeeReminderMinutes: 30 }],
  ] as const)('two failed saves of %s return to the server value, in memory and on disk', async (_name, one, two) => {
    const saves = [deferred<unknown>(), deferred<unknown>()] as const;
    mockApi.put.mockReturnValueOnce(saves[0].promise).mockReturnValueOnce(saves[1].promise);
    const { updatePrefs } = useNotificationPrefsStore.getState();
    const results = [updatePrefs(one), updatePrefs(two)] as const;
    saves[0].reject(new Error('timed out'));
    await expect(results[0]).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs).toMatchObject(two);
    saves[1].reject(new Error('timed out'));
    await expect(results[1]).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(JSON.parse(localStorage.getItem('festie-notification-prefs')!).state.prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it('a load that answers during a save keeps the change, and a failure returns to the loaded value', async () => {
    const save = deferred<unknown>();
    mockApi.put.mockReturnValueOnce(save.promise);
    const saving = useNotificationPrefsStore.getState().updatePrefs({ mustSeeReminderMinutes: 30 });
    mockApi.get.mockResolvedValueOnce({ mustSeeReminderMinutes: 5 });
    await useNotificationPrefsStore.getState().loadPrefs();
    expect(useNotificationPrefsStore.getState().prefs.mustSeeReminderMinutes).toBe(30);
    // A kill here must not leave a value on disk that the server never accepted.
    expect(JSON.parse(localStorage.getItem('festie-notification-prefs')!).state.prefs.mustSeeReminderMinutes).toBe(5);
    save.reject(new Error('timed out'));
    await expect(saving).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs.mustSeeReminderMinutes).toBe(5);
  });

  it('a failed quiet-hours save restores the zone it pinned', async () => {
    mockApi.put.mockRejectedValue(new Error('offline'));
    await expect(useNotificationPrefsStore.getState().updatePrefs({ dndStart: '23:00', dndEnd: '08:00' })).rejects.toThrow();
    expect(useNotificationPrefsStore.getState().prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });
});

describe('notificationPrefsStore persistence', () => {
  const KEY = 'festie-notification-prefs';
  const blob = (prefs: object) => JSON.stringify({ state: { prefs }, version: 0 });
  const savedPrefs = () => JSON.parse(localStorage.getItem(KEY)!).state.prefs;

  beforeEach(() => {
    resetAllStores();
    mockApi.get.mockReset();
    mockApi.put.mockReset();
  });

  it('restores the saved prefs after an offline restart, without claiming the server answered', async () => {
    mockApi.get.mockResolvedValueOnce({ mustSeeReminderMinutes: 30, setReminders: 0 });
    await useNotificationPrefsStore.getState().loadPrefs();
    const disk = localStorage.getItem(KEY)!;
    expect(Object.keys(JSON.parse(disk).state)).toEqual(['prefs']);

    // A new process starts from the defaults, then reads the disk.
    useNotificationPrefsStore.setState({ prefs: DEFAULT_NOTIFICATION_PREFS, loaded: false });
    localStorage.setItem(KEY, disk);
    await useNotificationPrefsStore.persist.rehydrate();
    mockApi.get.mockRejectedValueOnce(new Error('offline'));
    await expect(useNotificationPrefsStore.getState().loadPrefs()).rejects.toThrow();

    const s = useNotificationPrefsStore.getState();
    expect(s.prefs).toMatchObject({ mustSeeReminderMinutes: 30, setReminders: false });
    expect(s.loaded).toBe(false);
  });

  it('fills a key that an older saved blob lacks', async () => {
    localStorage.setItem(KEY, blob({ setReminders: false }));
    await useNotificationPrefsStore.persist.rehydrate();
    expect(useNotificationPrefsStore.getState().prefs).toEqual({ ...DEFAULT_NOTIFICATION_PREFS, setReminders: false });
  });

  describe('with async storage, as on the phone', () => {
    let original: ReturnType<typeof useNotificationPrefsStore.persist.getOptions>['storage'];
    let read = deferred<string | null>();
    let disk = '';

    beforeEach(() => {
      original = useNotificationPrefsStore.persist.getOptions().storage;
      read = deferred();
      disk = blob({ mustSeeReminderMinutes: 30 });
      useNotificationPrefsStore.persist.setOptions({
        storage: createJSONStorage(() => ({
          getItem: () => read.promise,
          setItem: async (_key: string, value: string) => { disk = value; },
          removeItem: async () => {},
        })),
      });
    });
    afterEach(() => useNotificationPrefsStore.persist.setOptions({ storage: original }));

    it('puts the saved prefs back on disk when a load started before they were read', async () => {
      const hydrated = useNotificationPrefsStore.persist.rehydrate();
      const saved = disk;
      const answer = deferred<unknown>();
      mockApi.get.mockReturnValueOnce(answer.promise);
      const loading = useNotificationPrefsStore.getState().loadPrefs();
      read.resolve(saved);
      await hydrated;
      // The request is still out; a kill here must not lose the setting.
      expect(JSON.parse(disk).state.prefs.mustSeeReminderMinutes).toBe(30);
      answer.resolve({});
      await loading;
    });

    it('keeps the server answer when the disk is slower', async () => {
      const hydrated = useNotificationPrefsStore.persist.rehydrate();
      const saved = disk;
      mockApi.get.mockResolvedValueOnce({ mustSeeReminderMinutes: 5 });
      await useNotificationPrefsStore.getState().loadPrefs();
      read.resolve(saved);
      await hydrated;
      expect(useNotificationPrefsStore.getState().prefs.mustSeeReminderMinutes).toBe(5);
    });
  });

  describe('after sign-out', () => {
    it('drops a load that answers late, in memory and on disk', async () => {
      const answer = deferred<unknown>();
      mockApi.get.mockReturnValueOnce(answer.promise);
      const loading = useNotificationPrefsStore.getState().loadPrefs();
      resetAllStores();
      answer.resolve({ mustSeeReminderMinutes: 30, setReminders: 0 });
      await loading;
      expect(useNotificationPrefsStore.getState()).toMatchObject({ prefs: DEFAULT_NOTIFICATION_PREFS, loaded: false });
      expect(savedPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
    });

    it('drops a late load while the next account is loading', async () => {
      const answers = [deferred<unknown>(), deferred<unknown>()] as const;
      mockApi.get.mockReturnValueOnce(answers[0].promise).mockReturnValueOnce(answers[1].promise);
      const { loadPrefs } = useNotificationPrefsStore.getState();
      const first = loadPrefs();
      resetAllStores();
      const second = loadPrefs();
      answers[0].resolve({ setReminders: 0 });
      await first;
      expect(useNotificationPrefsStore.getState()).toMatchObject({ prefs: DEFAULT_NOTIFICATION_PREFS, isLoading: true });
      answers[1].resolve({ mustSeeReminderMinutes: 10 });
      await second;
      expect(savedPrefs()).toEqual({ ...DEFAULT_NOTIFICATION_PREFS, mustSeeReminderMinutes: 10 });
    });

    it('does not roll a failed save of the old account back into the next one', async () => {
      mockApi.get.mockResolvedValueOnce({ setReminders: 0 });
      await useNotificationPrefsStore.getState().loadPrefs();
      const save = deferred<unknown>();
      mockApi.put.mockReturnValueOnce(save.promise);
      const saving = useNotificationPrefsStore.getState().updatePrefs({ setReminders: true });
      resetAllStores();
      save.reject(new Error('offline'));
      await expect(saving).rejects.toThrow();
      expect(savedPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
      expect(useNotificationPrefsStore.getState().error).toBeNull();
    });
  });

  describe('when a session ends without a sign-out', () => {
    const signIn = (id: string) => useAuthStore.getState().setUser({ id, username: id } as User);
    const endSession = () => useAuthStore.getState().setUser(null);

    /** Account A saved its settings; then a new process reads the disk with nobody signed in. */
    async function restartAfterA() {
      signIn('a');
      mockApi.get.mockResolvedValueOnce({ mustSeeReminderMinutes: 30, setReminders: 0 });
      await useNotificationPrefsStore.getState().loadPrefs();
      const disk = localStorage.getItem(KEY)!;
      endSession();
      resetAllStores();
      localStorage.setItem(KEY, disk);
      await useNotificationPrefsStore.persist.rehydrate();
    }

    afterEach(() => endSession());

    it('gives the next account the defaults, in memory and on disk', async () => {
      await restartAfterA();
      signIn('b');
      expect(useNotificationPrefsStore.getState()).toMatchObject({ prefs: DEFAULT_NOTIFICATION_PREFS, loaded: false });
      expect(savedPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
    });

    it('keeps the settings when the same account comes back', async () => {
      await restartAfterA();
      signIn('a');
      expect(useNotificationPrefsStore.getState().prefs).toMatchObject({ mustSeeReminderMinutes: 30, setReminders: false });
    });

    it('ignores another account\'s settings when the disk answers after the sign-in', async () => {
      await restartAfterA();
      const disk = localStorage.getItem(KEY)!;
      resetAllStores();
      signIn('b');
      localStorage.setItem(KEY, disk);
      await useNotificationPrefsStore.persist.rehydrate();
      expect(useNotificationPrefsStore.getState().prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
      expect(savedPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
    });

    it('drops a load of the old account that answers after the next one signed in', async () => {
      signIn('a');
      const answer = deferred<unknown>();
      mockApi.get.mockReturnValueOnce(answer.promise);
      const loading = useNotificationPrefsStore.getState().loadPrefs();
      endSession();
      signIn('b');
      answer.resolve({ setReminders: 0 });
      await loading;
      expect(savedPrefs()).toEqual(DEFAULT_NOTIFICATION_PREFS);
    });

    it('forgets the owner at sign-out', () => {
      signIn('a');
      expect(JSON.parse(localStorage.getItem(KEY)!).state.ownerId).toBe('a');
      endSession();
      resetAllStores();
      expect(JSON.parse(localStorage.getItem(KEY)!).state).not.toHaveProperty('ownerId');
    });
  });
});

describe('notificationPrefsStore quiet-hours zone', () => {

  beforeEach(() => {
    useNotificationPrefsStore.setState({ prefs: DEFAULT_NOTIFICATION_PREFS, loaded: false });
    mockApi.get.mockReset();
    mockApi.put.mockReset();
    mockApi.put.mockResolvedValue({});
  });

  it('sends the device zone when a quiet-hours window is set', async () => {
    const real = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await useNotificationPrefsStore.getState().updatePrefs({ dndStart: '23:00', dndEnd: '08:00' });
    expect(mockApi.put).toHaveBeenCalledWith('/notifications/prefs', {
      dndStart: '23:00',
      dndEnd: '08:00',
      dndTimeZone: real,
    });
  });

  it('re-saves the zone on load when it differs from the device zone', async () => {
    mockApi.get.mockResolvedValue({ dndStart: '23:00', dndEnd: '08:00', dndTimeZone: 'Stale/Zone' });
    const real = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await useNotificationPrefsStore.getState().loadPrefs();
    expect(mockApi.put).toHaveBeenCalledWith('/notifications/prefs', { dndTimeZone: real });
  });

  it('a failed background zone sync reverts the zone and sets no error', async () => {
    mockApi.get.mockResolvedValue({ dndStart: '23:00', dndEnd: '08:00', dndTimeZone: 'Stale/Zone' });
    mockApi.put.mockRejectedValue(new Error('offline'));
    await useNotificationPrefsStore.getState().loadPrefs();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const state = useNotificationPrefsStore.getState();
    expect(state.prefs.dndTimeZone).toBe('Stale/Zone');
    expect(state.error).toBeNull();
  });

  it('defaults the new prefs and maps an unsupported must-see lead to null', async () => {
    mockApi.get.mockResolvedValue({ mustSeeReminderMinutes: 20 });
    await useNotificationPrefsStore.getState().loadPrefs();
    const p = useNotificationPrefsStore.getState().prefs;
    expect(p.crewMeetingPoints).toBe(true);
    expect(p.crewPolls).toBe(true);
    expect(p.crewMoney).toBe(true);
    expect(p.crewRides).toBe(true);
    expect(p.mustSeeReminderMinutes).toBeNull();
  });

  it('keeps a supported must-see lead', async () => {
    mockApi.get.mockResolvedValue({ mustSeeReminderMinutes: 30 });
    await useNotificationPrefsStore.getState().loadPrefs();
    expect(useNotificationPrefsStore.getState().prefs.mustSeeReminderMinutes).toBe(30);
  });

  it('does not re-save when quiet hours are off', async () => {
    mockApi.get.mockResolvedValue({});
    await useNotificationPrefsStore.getState().loadPrefs();
    expect(mockApi.put).not.toHaveBeenCalled();
  });
});
