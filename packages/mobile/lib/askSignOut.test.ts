import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECKIN_COPY, COPY } from '@festie/shared/constants';

const h = vi.hoisted(() => ({ alert: vi.fn(), running: vi.fn(), end: vi.fn() }));
vi.mock('./ask', () => ({ ask: h.alert }));
vi.mock('@festie/shared/services/checkin', () => ({ runningCheckins: h.running, endCheckins: h.end }));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => ({ pendingSync: 1, failedSync: [] }) } }));

const { askSignOut } = await import('./askSignOut');

const signOut = vi.fn();
const setBusy = vi.fn();
const busy = () => setBusy.mock.calls.at(-1)?.[0] as boolean | undefined;
type Button = { text: string; style?: string; onPress?: () => void };
const shown = () => {
  const [title, message, buttons] = h.alert.mock.calls.at(-1) as [string, string, Button[]];
  return { title, message, labels: buttons?.map((b) => b.text), press: (text: string) => buttons.find((b) => b.text === text)!.onPress!() };
};

beforeEach(() => {
  for (const fn of [h.alert, h.running, h.end, signOut, setBusy]) fn.mockReset();
  h.running.mockResolvedValue({ crewIds: ['c1'], timer: true });
});

describe('askSignOut', () => {
  it('asks the plain question when no timer runs', async () => {
    h.running.mockResolvedValue({ crewIds: [], timer: false });
    await askSignOut(signOut, setBusy);
    expect(shown().message).toBe(COPY.auth.signOutConfirm(1));
    expect(shown().labels).toEqual(['Cancel', 'Sign out']);
    shown().press('Sign out');
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('says so when nobody could tell if a timer runs, and has none to end', async () => {
    h.running.mockResolvedValue({ crewIds: [], timer: 'unknown' });
    await askSignOut(signOut, setBusy);
    expect(shown().message).toBe(COPY.auth.signOutConfirm(1, 'unknown'));
    expect(shown().labels).toEqual(['Cancel', 'Sign out']);
  });

  it('warns about a running timer, and leaves it alone on a plain sign-out', async () => {
    await askSignOut(signOut, setBusy);
    expect(shown().message).toBe(COPY.auth.signOutConfirm(1, true));
    expect(shown().labels).toEqual(['Cancel', COPY.auth.signOutEndTimer, 'Sign out']);
    shown().press('Sign out');
    expect(signOut).toHaveBeenCalledOnce();
    expect(h.end).not.toHaveBeenCalled();
  });

  it('ends the timer first when asked, then signs out', async () => {
    h.end.mockResolvedValue(null);
    await askSignOut(signOut, setBusy);
    shown().press(COPY.auth.signOutEndTimer);
    expect(signOut).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(h.end).toHaveBeenCalledWith(['c1']);
  });

  it('keeps the person signed in when the timer could not be ended, and says why', async () => {
    h.end.mockResolvedValue('No signal');
    await askSignOut(signOut, setBusy);
    shown().press(COPY.auth.signOutEndTimer);
    await vi.waitFor(() => expect(h.alert).toHaveBeenCalledTimes(2));
    expect(h.alert).toHaveBeenLastCalledWith(CHECKIN_COPY.title, 'No signal');
    expect(signOut).not.toHaveBeenCalled();
    expect(busy()).toBe(false);
  });

  it('holds the row while it looks for a timer and while it ends one, and not while the question waits', async () => {
    let ended!: (failure: string | null) => void;
    h.end.mockReturnValue(new Promise((resolve) => (ended = resolve)));
    const asked = askSignOut(signOut, setBusy);
    expect(busy()).toBe(true);
    await asked;
    expect(busy()).toBe(false);
    shown().press(COPY.auth.signOutEndTimer);
    await Promise.resolve();
    expect(busy()).toBe(true);
    ended(null);
    await vi.waitFor(() => expect(busy()).toBe(false));
    expect(signOut).toHaveBeenCalledOnce();
  });
});
