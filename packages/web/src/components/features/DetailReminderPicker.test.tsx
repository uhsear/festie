import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const push = {
  permissionState: 'granted' as string,
  unsupportedReason: null as string | null,
  requestPermission: vi.fn(async () => 'granted'),
  registerToken: vi.fn(async () => {}),
};
const navigate = vi.fn();
vi.mock('../../hooks/usePushNotifications', () => ({ usePushNotifications: () => push }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toastError }) }));

import { useFestivalStore, useNotificationPrefsStore } from '@festie/shared/stores';
import DetailReminderPicker from './DetailReminderPicker';

describe('DetailReminderPicker', () => {
  const onReminderClick = vi.fn(async () => {});

  beforeEach(() => {
    vi.clearAllMocks();
    push.permissionState = 'granted';
    push.unsupportedReason = null;
    useNotificationPrefsStore.setState({
      prefs: { ...useNotificationPrefsStore.getState().prefs, setReminders: true },
      loadPrefs: vi.fn(async () => {}),
    } as never);
  });

  const renderWith = (reminder: number | undefined) =>
    render(<DetailReminderPicker myReminder={reminder} reminderBusy={null} onReminderClick={onReminderClick} />);

  it('disables the lead-time buttons for an archived festival', () => {
    useFestivalStore.setState({ currentFestival: { id: 'f', name: 'Old', archivedAt: '2026-01-01T00:00:00Z' } } as never);
    renderWith(undefined);
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
    useFestivalStore.setState({ currentFestival: null } as never);
  });

  it('renders no delivery line when no reminder is set', () => {
    push.permissionState = 'denied';
    renderWith(undefined);
    // The live region stays mounted so screen readers announce text added later.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('renders no delivery line when delivery works', () => {
    renderWith(15);
    // The live region stays mounted so screen readers announce text added later.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each([
    ['default', null, "Notifications are off, so this reminder can't reach you."],
    ['denied', null, `Notifications are blocked for ${window.location.host}. Allow them in your browser settings to get this reminder.`],
    ['unsupported', 'ios-needs-install', 'To get reminders on iPhone, add Festie to your Home Screen first.'],
    ['unsupported', 'browser', "This browser can't show reminders. Use the Festie app or another browser."],
    ['unsupported', 'not-configured', "Reminders aren't set up on this server."],
  ])('shows the copy for permission %s / %s', (state, reason, copy) => {
    push.permissionState = state;
    push.unsupportedReason = reason;
    renderWith(15);
    expect(screen.getByRole('status')).toHaveTextContent(copy);
  });

  it('toasts when turning notifications on fails', async () => {
    push.permissionState = 'default';
    const err = new Error('denied by policy');
    push.requestPermission.mockRejectedValueOnce(err);
    renderWith(15);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Turn on' }));
    expect(toastError).toHaveBeenCalledWith(err, expect.any(String));
  });

  it('shows the Account line when the preference is off and navigates', async () => {
    useNotificationPrefsStore.setState({
      prefs: { ...useNotificationPrefsStore.getState().prefs, setReminders: false },
    } as never);
    renderWith(15);
    expect(screen.getByRole('status')).toHaveTextContent('Reminders are off in More.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Turn on in More' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/account', hash: 'notifications' });
  });

  it('Turn on requests permission, then registers the token', async () => {
    push.permissionState = 'default';
    renderWith(15);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Turn on' }));
    expect(push.requestPermission).toHaveBeenCalledOnce();
    expect(push.registerToken).toHaveBeenCalledOnce();
  });

  it('groups the options under the visible title', () => {
    render(<DetailReminderPicker myReminder={undefined} reminderBusy={null} onReminderClick={onReminderClick} />);
    expect(screen.getByRole('group', { name: 'Remind me before it starts' })).toBeInTheDocument();
  });

  it('disables Turn on while the request runs and reports the result', async () => {
    push.permissionState = 'default';
    let resolve: (v: string) => void = () => {};
    push.requestPermission.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    renderWith(15);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(screen.getByRole('button', { name: 'Turning on…' })).toBeDisabled();
    resolve('granted');
    expect(await screen.findByText('Notifications are on.')).toBeInTheDocument();
  });

  it('renders all reminder option labels', () => {
    render(<DetailReminderPicker myReminder={undefined} reminderBusy={null} onReminderClick={onReminderClick} />);
    expect(screen.getByText('5 min')).toBeInTheDocument();
    expect(screen.getByText('10 min')).toBeInTheDocument();
    expect(screen.getByText('15 min')).toBeInTheDocument();
    expect(screen.getByText('30 min')).toBeInTheDocument();
    expect(screen.getByText('1 hr')).toBeInTheDocument();
  });

  it('calls onReminderClick with the correct minute value when an option is clicked', async () => {
    const user = userEvent.setup();
    render(<DetailReminderPicker myReminder={undefined} reminderBusy={null} onReminderClick={onReminderClick} />);
    await user.click(screen.getByRole('button', { name: 'Remind me 15 minutes before' }));
    expect(onReminderClick).toHaveBeenCalledWith(15);
  });

  it('clears the reminder (calls with null) when the active option is clicked', async () => {
    const user = userEvent.setup();
    render(<DetailReminderPicker myReminder={30} reminderBusy={null} onReminderClick={onReminderClick} />);
    // The name stays 'Remind me N before' (label-in-name); aria-pressed carries the state.
    await user.click(screen.getByRole('button', { name: 'Remind me 30 minutes before' }));
    expect(onReminderClick).toHaveBeenCalledWith(null);
  });

  it('shows the must-see default, pins it on tap, and links to Account to turn it off', async () => {
    const user = userEvent.setup();
    render(
      <DetailReminderPicker myReminder={15} reminderIsDefault reminderBusy={null} onReminderClick={onReminderClick} />,
    );
    expect(screen.getByText(/Default for must-see picks/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remind me 15 minutes before' }));
    expect(onReminderClick).toHaveBeenCalledWith(15);
    await user.click(screen.getByRole('button', { name: 'turn it off in More' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/account', hash: 'notifications' });
  });

  it('disables all buttons while a reminder action is busy', () => {
    render(<DetailReminderPicker myReminder={undefined} reminderBusy={10} onReminderClick={onReminderClick} />);
    for (const btn of screen.getAllByRole('button')) {
      expect(btn).toBeDisabled();
    }
  });

  it('does not invoke onReminderClick when a busy button is clicked', async () => {
    const user = userEvent.setup();
    render(<DetailReminderPicker myReminder={undefined} reminderBusy={10} onReminderClick={onReminderClick} />);
    await user.click(screen.getByText('5 min'));
    expect(onReminderClick).not.toHaveBeenCalled();
  });

  it('applies active styling and aria-pressed to the matching option', () => {
    render(<DetailReminderPicker myReminder={60} reminderBusy={null} onReminderClick={onReminderClick} />);
    const active = screen.getByRole('button', { name: 'Remind me 1 hour before' });
    expect(active).toHaveAttribute('aria-pressed', 'true');
    expect(active.className).toContain('border-accent-aqua');

    const inactive = screen.getByRole('button', { name: 'Remind me 5 minutes before' });
    expect(inactive).toHaveAttribute('aria-pressed', 'false');
    expect(inactive.className).not.toContain('border-accent-aqua');
  });

  it('marks the active option with a check, not colour alone', () => {
    render(<DetailReminderPicker myReminder={60} reminderBusy={null} onReminderClick={onReminderClick} />);
    expect(screen.getByRole('button', { name: 'Remind me 1 hour before' }).querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Remind me 5 minutes before' }).querySelector('svg')).toBeNull();
  });

  describe('20 minutes before the set starts', () => {
    const chip = (name: string) => screen.getByRole('button', { name: `Remind me ${name} before` });
    const renderSoon = (props: { myReminder?: number; reminderIsDefault?: boolean }, minutesLeft = 20) =>
      render(
        <DetailReminderPicker
          myReminder={undefined}
          reminderBusy={null}
          onReminderClick={onReminderClick}
          startMs={Date.now() + minutesLeft * 60_000}
          {...props}
        />,
      );

    it('offers only the times that can still arrive', async () => {
      renderSoon({});
      for (const name of ['5 minutes', '10 minutes', '15 minutes']) expect(chip(name)).toBeEnabled();
      for (const name of ['30 minutes', '1 hour']) expect(chip(name)).toBeDisabled();
      await userEvent.setup().click(chip('15 minutes'));
      expect(onReminderClick).toHaveBeenCalledWith(15);
    });

    it('keeps a chosen reminder that already fired checked, and lets a tap clear it', async () => {
      renderSoon({ myReminder: 30 });
      expect(chip('30 minutes')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('30 minutes')).not.toHaveAttribute('aria-disabled');
      await userEvent.setup().click(chip('30 minutes'));
      expect(onReminderClick).toHaveBeenCalledWith(null);
    });

    it('locks a must-see default whose time has passed, because a tap would save it', async () => {
      renderSoon({ myReminder: 30, reminderIsDefault: true });
      expect(chip('30 minutes')).toHaveAttribute('aria-pressed', 'true');
      expect(chip('30 minutes')).toHaveAttribute('aria-disabled', 'true');
      await userEvent.setup().click(chip('30 minutes'));
      expect(onReminderClick).not.toHaveBeenCalled();
    });

    it('checks the time again on a tap, for a chip that went stale since the last clock tick', () => {
      renderSoon({}, 15.5);
      expect(chip('15 minutes')).toBeEnabled();
      const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 45_000);
      fireEvent.click(chip('15 minutes'));
      later.mockRestore();
      expect(onReminderClick).not.toHaveBeenCalled();
    });
  });
});
