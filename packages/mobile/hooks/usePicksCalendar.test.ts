import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  files: [] as unknown[][],
  alert: vi.fn(),
  shareAsync: vi.fn(),
  showToast: vi.fn(),
  state: {
    currentFestival: { id: 'f1', name: 'Bonnaroo' },
    currentProfile: null,
    picks: { s1: 'must' },
    sets: [],
    stages: [],
    prefs: { mustSeeReminderMinutes: 30 },
  },
}));

// No React renderer in this node harness: the hook body runs once and its callbacks are called directly.
vi.mock('react', () => ({ useCallback: (fn: unknown) => fn, useState: (v: unknown) => [v, vi.fn()] }));
vi.mock('react-native', () => ({ Alert: { alert: h.alert }, Linking: {}, Platform: { OS: 'ios' }, Share: {} }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      h.files.push(parts);
      this.uri = parts.join('/');
    }
    create() {}
    write() {}
  },
}));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: h.shareAsync }));
vi.mock('@festie/shared/stores', () => {
  const store = (selector: (s: typeof h.state) => unknown) => selector(h.state);
  return {
    selectMyPicks: (s: typeof h.state) => s.picks,
    useFestivalDataStore: store,
    useNotificationPrefsStore: store,
    useUIStore: { getState: () => ({ showToast: h.showToast }) },
  };
});
vi.mock('@festie/shared/utils', () => ({
  buildPicksIcsExport: () => ({ ics: 'BEGIN:VCALENDAR', fileName: 'festie-planted-picks.ics' }),
  describeIcsExport: () => 'Added 1 set to your calendar file.',
  nativeSharePayload: vi.fn(),
}));
vi.mock('@festie/shared/services', () => ({ mapErrorToUserMessage: () => '', fetchCalendarLinks: vi.fn() }));
vi.mock('./useHaptics', () => ({ useHaptics: () => ({ tap: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));

const { usePicksCalendar } = await import('./usePicksCalendar');

it('shares the calendar file under the name that the shared helper returns', async () => {
  // With no profile this is a guest, who gets the file at once.
  usePicksCalendar().handleAddToCalendar();
  await vi.waitFor(() => expect(h.showToast).toHaveBeenCalled());
  expect(h.alert).not.toHaveBeenCalled();
  expect(h.files).toEqual([['file:///cache', 'festie-planted-picks.ics']]);
  expect(h.shareAsync).toHaveBeenCalledWith('file:///cache/festie-planted-picks.ics', expect.anything());
});
