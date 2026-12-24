import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));

const requestPermission = vi.fn();
const registerToken = vi.fn();
const unregisterToken = vi.fn();
const retry = vi.fn();
let push: Record<string, unknown>;
vi.mock('../../hooks/usePushNotifications', () => ({ usePushNotifications: () => push }));

// The store is consumed via selectors: useNotificationPrefsStore((s) => s.x).
// We hold a mutable state object and run the selector against it, mirroring the
// real zustand store surface (prefs / loadPrefs / updatePrefs / isLoading / error).
const mockLoadPrefs = vi.fn().mockResolvedValue(undefined);
const mockUpdatePrefs = vi.fn().mockResolvedValue(undefined);

let storeState: Record<string, unknown>;

const basePrefs = {
  crewUpdates: true,
  setReminders: true,
  scheduleChanges: true,
  lineupDrops: true,
  crewReformed: true,
  crewNudges: true,
  crewMeetingPoints: true,
  wrapReady: true,
  mustSeeReminderMinutes: null,
  dndStart: null,
  dndEnd: null,
};

const mockSetTopic = vi.fn().mockResolvedValue(undefined);
let topicsState: {
  festival: { id: string; name: string } | null;
  subs: { crew: boolean; schedule: boolean } | null;
  error: boolean;
};

function resetStore(overrides: Record<string, unknown> = {}) {
  storeState = {
    prefs: { ...basePrefs },
    loaded: true,
    isLoading: false,
    error: null,
    loadPrefs: mockLoadPrefs,
    updatePrefs: mockUpdatePrefs,
    ...overrides,
  };
}

vi.mock('@festie/shared/stores', () => ({
  useNotificationPrefsStore: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(storeState), {
    getState: () => storeState,
  }),
}));

vi.mock('@festie/shared/hooks', () => ({
  useNotificationTopics: () => ({ ...topicsState, setTopic: mockSetTopic }),
}));

import { ACCOUNT_COPY, NOTIFICATION_TOPIC_COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';
import NotificationSection from './NotificationSection';
import '@/test-a11y';

beforeEach(() => {
  vi.clearAllMocks();
  mockLoadPrefs.mockResolvedValue(undefined);
  mockUpdatePrefs.mockResolvedValue(undefined);
  mockSetTopic.mockResolvedValue(undefined);
  topicsState = { festival: null, subs: null, error: false };
  useUIStore.setState({ offlineMode: false });
  resetStore();
  push = {
    isSupported: true,
    checking: false,
    keyError: false,
    unsupportedReason: null,
    permission: 'default',
    // Derived as the hook derives it, so a test that changes `permission` or `isSupported` moves this too.
    get permissionState() {
      return this.isSupported ? this.permission : 'unsupported';
    },
    subscribed: false,
    retry,
    requestPermission,
    registerToken,
    unregisterToken,
  };
});

describe('NotificationSection', () => {
  it('hides the push controls while checking or when push is not configured', () => {
    push.checking = true;
    const { rerender } = render(<NotificationSection />);
    expect(screen.queryByText('Push notifications')).toBeNull();
    expect(screen.getByText('Notification types')).toBeInTheDocument();
    push.checking = false;
    push.unsupportedReason = 'not-configured';
    rerender(<NotificationSection />);
    expect(screen.queryByText('Push notifications')).toBeNull();
    expect(screen.getByText('Notification types')).toBeInTheDocument();
  });

  it('offers retry when the key request failed', async () => {
    push.keyError = true;
    render(<NotificationSection />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });

  it('explains the Home Screen requirement on iOS', () => {
    push.isSupported = false;
    push.unsupportedReason = 'ios-needs-install';
    render(<NotificationSection />);
    expect(screen.getByText('Add to Home Screen')).toBeInTheDocument();
  });

  it('says so when the browser is unsupported', () => {
    push.isSupported = false;
    render(<NotificationSection />);
    expect(screen.getByText(/can't show push notifications/)).toBeInTheDocument();
  });

  it('tells the user how to unblock a denied permission', () => {
    push.permission = 'denied';
    render(<NotificationSection />);
    expect(screen.getByText(NOTIFICATION_TOPIC_COPY.pushBlocked)).toBeInTheDocument();
  });

  it('requests permission, registers and toasts on grant', async () => {
    requestPermission.mockResolvedValue('granted');
    registerToken.mockResolvedValue(undefined);
    render(<NotificationSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Push notifications enabled.', 'success'));
    expect(registerToken).toHaveBeenCalled();
  });

  it('toasts an error when permission is denied and skips registration', async () => {
    requestPermission.mockResolvedValue('denied');
    render(<NotificationSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/Notifications are blocked/), 'error'));
    expect(registerToken).not.toHaveBeenCalled();
  });

  it('shows the fallback, not the raw browser string, when the permission request fails', async () => {
    requestPermission.mockRejectedValue(new Error('Subscription failed - no active Service Worker'));
    render(<NotificationSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(null, "Couldn't turn on notifications. Try again."));
  });

  it('keeps the message of a server error from registering the token', async () => {
    const err = Object.assign(new Error('Too many devices'), { name: 'ApiClientError', status: 400, isNetworkError: false });
    requestPermission.mockResolvedValue('granted');
    registerToken.mockRejectedValue(err);
    render(<NotificationSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(err, expect.any(String)));
  });

  it('resubscribes without a prompt when permission is already granted', async () => {
    push.permission = 'granted';
    registerToken.mockResolvedValue(undefined);
    render(<NotificationSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(registerToken).toHaveBeenCalled());
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('disables notifications when subscribed', async () => {
    push.permission = 'granted';
    push.subscribed = true;
    unregisterToken.mockResolvedValue(undefined);
    render(<NotificationSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Turn off notifications' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Push notifications disabled.', 'success'));
  });

  it('has no structural accessibility violations', async () => {
    const { container } = render(<NotificationSection />);
    await expect(container).toBeAccessible();
  });
});

describe('NotificationSection preferences', () => {
  it('renders the heading and all toggle switches', () => {
    render(<NotificationSection />);
    expect(screen.getByText('Notification types')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Remind me before sets' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Crew updates' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Schedule changes' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Quiet hours' })).toBeInTheDocument();
  });

  it('loads prefs on mount', () => {
    render(<NotificationSection />);
    expect(mockLoadPrefs).toHaveBeenCalledTimes(1);
  });

  it('reflects current pref values via aria-checked', () => {
    resetStore({
      prefs: {
        ...basePrefs,
        crewUpdates: false,
        scheduleChanges: false,
        dndStart: null,
        dndEnd: null,
      },
    });
    render(<NotificationSection />);
    expect(screen.getByRole('switch', { name: 'Remind me before sets' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Crew updates' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Schedule changes' })).toHaveAttribute('aria-checked', 'false');
  });

  it('calls updatePrefs to turn OFF an enabled toggle', async () => {
    const user = userEvent.setup();
    render(<NotificationSection />);
    await user.click(screen.getByRole('switch', { name: 'Remind me before sets' }));
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ setReminders: false });
  });

  it('calls updatePrefs to turn ON a disabled toggle', async () => {
    const user = userEvent.setup();
    resetStore({
      prefs: {
        ...basePrefs,
        crewUpdates: false,
        scheduleChanges: true,
        dndStart: null,
        dndEnd: null,
      },
    });
    render(<NotificationSection />);
    await user.click(screen.getByRole('switch', { name: 'Crew updates' }));
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ crewUpdates: true });
  });

  it('shows quiet hours OFF when no DND window is set', () => {
    render(<NotificationSection />);
    expect(screen.getByRole('switch', { name: 'Quiet hours' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('11:00 PM–8:00 AM. SOS and "Looking for you" still come through.')).toBeInTheDocument();
  });

  it('shows quiet hours ON when a DND window is set', () => {
    resetStore({
      prefs: {
        ...basePrefs,
        crewUpdates: true,
        scheduleChanges: true,
        dndStart: '23:00',
        dndEnd: '08:00',
      },
    });
    render(<NotificationSection />);
    expect(screen.getByRole('switch', { name: 'Quiet hours' })).toHaveAttribute('aria-checked', 'true');
  });

  it('names the quiet-hours zone in the caption when one is stored', () => {
    resetStore({
      prefs: {
        ...basePrefs,
        crewUpdates: true,
        scheduleChanges: true,
        dndStart: '23:00',
        dndEnd: '08:00',
        dndTimeZone: 'America/Los_Angeles',
      },
    });
    render(<NotificationSection />);
    expect(screen.getByText('11:00 PM–8:00 AM (Los Angeles time). SOS and "Looking for you" still come through.')).toBeInTheDocument();
  });

  it('enabling quiet hours sends a DND start/end window to updatePrefs', async () => {
    const user = userEvent.setup();
    render(<NotificationSection />);
    await user.click(screen.getByRole('switch', { name: 'Quiet hours' }));
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ dndStart: '23:00', dndEnd: '08:00' });
  });

  it('disabling quiet hours clears the DND window via updatePrefs', async () => {
    const user = userEvent.setup();
    resetStore({
      prefs: {
        ...basePrefs,
        crewUpdates: true,
        scheduleChanges: true,
        dndStart: '23:00',
        dndEnd: '08:00',
      },
    });
    render(<NotificationSection />);
    await user.click(screen.getByRole('switch', { name: 'Quiet hours' }));
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ dndStart: null, dndEnd: null });
  });

  it('renders without crashing in the loading state', () => {
    resetStore({ isLoading: true, loaded: true });
    render(<NotificationSection />);
    // Already loaded: a background refresh keeps the toggles on screen.
    expect(screen.getByRole('switch', { name: 'Remind me before sets' })).toBeInTheDocument();
  });

  it('shows the load error with a retry, not default switches, when the first load failed', async () => {
    const user = userEvent.setup();
    resetStore({ error: "Couldn't load your notification settings. Try again.", loaded: false });
    render(<NotificationSection />);
    expect(screen.getByText('Notification types')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Crew updates' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your notification settings. Try again.");
    mockLoadPrefs.mockClear();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockLoadPrefs).toHaveBeenCalledTimes(1);
  });

  it('hides festival rows until the global prefs have loaded', () => {
    topicsState = { festival: { id: 'f1', name: 'EDC' }, subs: { crew: true, schedule: true }, error: false };
    resetStore({ error: "Couldn't load your notification settings. Try again.", loaded: false });
    render(<NotificationSection />);
    expect(screen.queryByText('Only for EDC')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('does not throw if updatePrefs rejects (failure is swallowed)', async () => {
    const user = userEvent.setup();
    mockUpdatePrefs.mockRejectedValue(new Error('network'));
    render(<NotificationSection />);
    await user.click(screen.getByRole('switch', { name: 'Schedule changes' }));
    await waitFor(() => expect(mockUpdatePrefs).toHaveBeenCalledWith({ scheduleChanges: false }));
    // No unhandled rejection / thrown error reaching the test.
    expect(screen.getByText('Notification types')).toBeInTheDocument();
  });

  it('toasts when a switch fails to save, so the failure is visible off screen', async () => {
    const user = userEvent.setup();
    toast.mockClear();
    mockUpdatePrefs.mockRejectedValue(new Error('network'));
    render(<NotificationSection />);
    await user.click(screen.getByRole('switch', { name: 'Schedule changes' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Couldn't update notification setting. Try again.", 'error'));
  });

  it('names the problem when a quiet-hours time is cleared, and when both times match', async () => {
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' }, loaded: true });
    const { container } = render(<NotificationSection />);
    const [, to] = Array.from(container.querySelectorAll('input[type="time"]')) as HTMLInputElement[];
    fireEvent.change(to!, { target: { value: '' } });
    fireEvent.blur(to!);
    expect(screen.getByText('Enter a start and end time.')).toBeInTheDocument();
    fireEvent.change(to!, { target: { value: '23:00' } });
    fireEvent.blur(to!);
    expect(screen.getByText("Start and end can't be the same.")).toBeInTheDocument();
  });

  it('shows skeletons from the very first render, before the load has even started', () => {
    resetStore({ isLoading: false, loaded: false });
    render(<NotificationSection />);
    expect(screen.queryByRole('switch', { name: 'Remind me before sets' })).toBeNull();
  });

  it('shows skeletons, not switches, until the first load finishes', () => {
    resetStore({ isLoading: true, loaded: false });
    const { rerender } = render(<NotificationSection />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    resetStore({ isLoading: false, loaded: true });
    rerender(<NotificationSection />);
    expect(screen.getByRole('switch', { name: 'Remind me before sets' })).toBeInTheDocument();
  });

  it('does not repeat a failed save inline, because it is already toasted', () => {
    resetStore({ error: "Couldn't save your notification settings. Try again.", loaded: true });
    render(<NotificationSection />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lets a tap on the label press its switch', async () => {
    const user = userEvent.setup();
    render(<NotificationSection />);
    await user.click(screen.getByText('Schedule changes'));
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ scheduleChanges: false });
  });

  it('marks the active quiet-hours chip with a check, not colour alone', () => {
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' } });
    render(<NotificationSection />);
    const active = screen.getByRole('button', { name: 'Nights', pressed: true });
    expect(active.querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: /Festival nights/, pressed: false }).querySelector('svg')).toBeNull();
  });

  it('flags the invalid time fields and announces a saved window', async () => {
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' } });
    const { container } = render(<NotificationSection />);
    const [from, to] = Array.from(container.querySelectorAll('input[type="time"]')) as HTMLInputElement[];
    fireEvent.change(to!, { target: { value: '23:00' } });
    fireEvent.blur(to!);
    const message = screen.getByText("Start and end can't be the same.");
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(to!.getAttribute('aria-describedby')).toBe(message.id);
    fireEvent.change(from!, { target: { value: '22:00' } });
    fireEvent.blur(from!);
    fireEvent.change(to!, { target: { value: '07:00' } });
    fireEvent.blur(to!);
    expect(await screen.findByText('Quiet hours saved')).toBeInTheDocument();
  });

  it('renders no per-festival rows when the user has not joined the festival', () => {
    render(<NotificationSection />);
    expect(screen.queryByText(/Only for/)).toBeNull();
  });

  it('disables the festival Crew updates switch when the global crewUpdates is off', () => {
    resetStore({ prefs: { ...basePrefs, crewUpdates: false }, loaded: true });
    topicsState = { festival: { id: 'f1', name: 'EDC' }, subs: { crew: true, schedule: true }, error: false };
    render(<NotificationSection />);
    expect(screen.getAllByRole('switch', { name: 'Crew updates' })).toHaveLength(1);
    const festivalSwitch = screen.getByRole('switch', { name: 'Crew updates for EDC' });
    expect(festivalSwitch).toBeDisabled();
    expect(festivalSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Off for every festival')).toBeInTheDocument();
  });

  it('shows two skeleton rows while the festival topics load', () => {
    topicsState = { festival: { id: 'f1', name: 'EDC' }, subs: null, error: false };
    resetStore({ loaded: true });
    render(<NotificationSection />);
    expect(screen.getByText('Only for EDC')).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('applies the Festival nights preset to updatePrefs', async () => {
    const user = userEvent.setup();
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' } });
    render(<NotificationSection />);
    await user.click(screen.getByRole('button', { name: /Festival nights/ }));
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ dndStart: '04:00', dndEnd: '11:00' });
  });

  it('does not render the crew rows that have no sender yet', () => {
    render(<NotificationSection />);
    for (const name of ['Polls', 'Money', 'Rides']) {
      expect(screen.queryByRole('switch', { name })).toBeNull();
    }
    expect(screen.getByRole('switch', { name: 'Meeting points' })).toBeInTheDocument();
  });

  it('saves the must-see lead time through updatePrefs', async () => {
    const user = userEvent.setup();
    render(<NotificationSection />);
    await user.selectOptions(screen.getByLabelText(/All my Must See sets/), '15');
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ mustSeeReminderMinutes: 15 });
  });

  it('disables the Must See choice while the reminder switch is off', () => {
    resetStore({ prefs: { ...basePrefs, setReminders: false }, loaded: true });
    render(<NotificationSection />);
    expect(screen.getByLabelText(/All my Must See sets/)).toBeDisabled();
  });

  it('says the lineup and reform toggles cover email as well as push', () => {
    render(<NotificationSection />);
    expect(screen.getAllByText('Push and email')).toHaveLength(2);
    expect(screen.getByText('Rate your sets and Wrap')).toBeInTheDocument();
  });

  it('says notifications are off, with no alert promise, when permission is granted but unsubscribed', () => {
    push.permission = 'granted';
    push.subscribed = false;
    render(<NotificationSection />);
    expect(screen.getByText(/Notifications are off on this browser/)).toBeInTheDocument();
    expect(screen.queryByText(/You'll get notified/)).toBeNull();
    expect(screen.queryByText(/SOS alerts from your crew/)).toBeNull();
  });

  it('links each hint to its switch with aria-describedby', () => {
    render(<NotificationSection />);
    const sw = screen.getByRole('switch', { name: 'Looking for you' });
    const hint = document.getElementById(sw.getAttribute('aria-describedby') ?? '');
    expect(hint).toHaveTextContent(/Also during quiet hours/);
  });

  it('warns on the reminder switch when this browser is not subscribed, and not when it is', () => {
    render(<NotificationSection />);
    const warning = 'Needs notifications on in this browser.';
    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Remind me before sets' }).getAttribute('aria-describedby')).toContain('warning');
    cleanup();
    push.permission = 'granted';
    push.subscribed = true;
    render(<NotificationSection />);
    expect(screen.queryByText(warning)).toBeNull();
  });

  it('shows the festival topics failure as an alert and retries by remounting the load', async () => {
    topicsState = { festival: { id: 'f1', name: 'EDC' }, subs: null, error: true };
    resetStore({ loaded: true });
    render(<NotificationSection />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load settings for EDC.");
    topicsState = { festival: { id: 'f1', name: 'EDC' }, subs: { crew: true, schedule: true }, error: false };
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('switch', { name: 'Crew updates for EDC' })).toBeInTheDocument();
  });

  it('spells the Festival nights window from the preset times', () => {
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' } });
    render(<NotificationSection />);
    expect(screen.getByRole('button', { name: 'Festival nights (4 AM to 11 AM)' })).toBeInTheDocument();
  });

  it('disables every preference control and explains why while offline', () => {
    useUIStore.setState({ offlineMode: true });
    topicsState = { festival: { id: 'f1', name: 'Fest' }, subs: { crew: true, schedule: true }, error: false };
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' } });
    const { container } = render(<NotificationSection />);
    expect(screen.getAllByText(NOTIFICATION_TOPIC_COPY.updateFailedOffline)).toHaveLength(1);
    for (const sw of screen.getAllByRole('switch')) expect(sw).toBeDisabled();
    expect(container.querySelector('select')).toBeDisabled();
    for (const input of Array.from(container.querySelectorAll('input[type="time"]'))) expect(input).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Nights' })).toBeDisabled();
    const controls = [
      ...screen.getAllByRole('switch'),
      ...container.querySelectorAll('select, input[type="time"]'),
      screen.getByRole('button', { name: 'Nights' }),
    ];
    for (const control of controls) {
      expect(control.getAttribute('aria-describedby')?.split(' ')).toContain(ACCOUNT_COPY.offlineNoteId);
    }
  });

  it('shows an SOS row that needs push, and always-on once subscribed', () => {
    const { rerender } = render(<NotificationSection />);
    expect(screen.getByText('Needs notifications on in this browser')).toBeInTheDocument();
    push.subscribed = true;
    push.permission = 'granted';
    rerender(<NotificationSection />);
    expect(screen.getByText('Always on')).toBeInTheDocument();
  });

  it('shows a visible saved cue after a valid time change and saves without a blur', async () => {
    resetStore({ prefs: { ...basePrefs, dndStart: '23:00', dndEnd: '08:00' } });
    const { container } = render(<NotificationSection />);
    const [from] = Array.from(container.querySelectorAll('input[type="time"]')) as HTMLInputElement[];
    fireEvent.change(from!, { target: { value: '22:00' } });
    expect(mockUpdatePrefs).toHaveBeenCalledWith({ dndStart: '22:00', dndEnd: '08:00' });
    expect(await screen.findByText('Quiet hours saved')).toBeVisible();
  });

  it('keeps the Share word readable and puts the festival heading under Notification types', () => {
    push.isSupported = false;
    push.unsupportedReason = 'ios-needs-install';
    topicsState = { festival: { id: 'f1', name: 'Fest' }, subs: { crew: true, schedule: true }, error: false };
    render(<NotificationSection />);
    expect(screen.getByText(/Tap the Share button in Safari/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Only for Fest' })).toBeInTheDocument();
  });
});
