import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { mockNavigate, logout } = vi.hoisted(() => ({ mockNavigate: vi.fn(), logout: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mockNavigate }));
vi.mock('@festie/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared')>()),
  useAuthStore: (selector: (s: { logout: typeof logout }) => unknown) => selector({ logout }),
}));
vi.mock('./UserMenuProfileCard', () => ({ default: () => null }));
const { unregisterPush } = vi.hoisted(() => ({ unregisterPush: vi.fn() }));
vi.mock('../../hooks/usePushNotifications', () => ({ unregisterPushOnSignOut: unregisterPush }));

import { OFFLINE_QUEUE_KEY } from '@festie/shared/services';
import * as checkin from '@festie/shared/services/checkin';
import type { RunningCheckins } from '@festie/shared/services/checkin';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { closeForPageBack } from '../../hooks/usePageBackCloses';
import { onLazyLoadFailed } from '../../lib/lazyMount';
import UserMenu from './UserMenu';

const question = vi.hoisted(() => ({ fail: false }));
vi.mock('../ui/ConfirmDialog', (importOriginal) => {
  if (question.fail) throw new Error('chunk failed');
  return importOriginal();
});
const { contentLoads } = vi.hoisted(() => ({ contentLoads: vi.fn() }));
vi.mock('./UserMenuContent', async (importOriginal) => {
  contentLoads();
  return importOriginal();
});

describe('UserMenu content', () => {
  // First in the file: the chunk loads once per module.
  it('loads the menu on pointer down, not with the page', async () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    expect(contentLoads).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByTestId('profile-badge'));
    await waitFor(() => expect(contentLoads).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('UserMenu sign out', () => {
  // Keep this first: the question stays loaded for the rest of the file.
  it('says so when the question does not load, and asks on the next tap', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const told = vi.fn();
    const stop = onLazyLoadFailed(told);
    question.fail = true;
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    const signOut = async () => {
      fireEvent.click(screen.getByTestId('profile-badge'));
      fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }, { timeout: 5000 }));
    };
    await signOut();
    await waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: /sign out/i })).toBeNull();
    question.fail = false;
    await signOut();
    expect(await screen.findByRole('dialog', { name: /sign out/i }, { timeout: 5000 })).toBeInTheDocument();
    expect(told).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
    stop();
    logged.mockRestore();
  });

  it('asks before signing out, like Account > Sign out, and removes the browser push token first', async () => {
    let finishCleanup!: () => void;
    unregisterPush.mockReturnValue(new Promise<void>((resolve) => { finishCleanup = resolve; }));
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    fireEvent.click(screen.getByTestId('profile-badge'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }, { timeout: 5000 }));
    expect(logout).not.toHaveBeenCalled();
    // The confirm dialog is its own chunk; the first import compiles it, which is slow on a loaded CI runner.
    const dialog = await screen.findByRole('dialog', { name: /sign out/i }, { timeout: 5000 });
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign out' }).find((b) => dialog.contains(b))!);
    expect(unregisterPush).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
    await act(async () => finishCleanup());
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('says how many unsent and failed changes signing out loses', async () => {
    // The question counts the queue itself: another tab can have queued since this tab counted.
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(['a', 'b'].map((clientId) => ({ clientId, status: 'pending', createdAt: Date.now() }))));
    useUIStore.setState({ pendingSync: 0, failedSync: [{ clientId: 'c1', label: 'Pick', error: 'x', at: 0 }] as never });
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    fireEvent.click(screen.getByTestId('profile-badge'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: /sign out/i }, { timeout: 5000 });
    await waitFor(() => expect(dialog).toHaveTextContent('3 unsent changes will be lost.'));
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    useUIStore.setState({ pendingSync: 0, failedSync: [] });
  });

  it('keeps the row in view and busy until the question shows, and closing the menu takes the question back', async () => {
    let found!: (timers: RunningCheckins) => void;
    const look = vi.spyOn(checkin, 'runningCheckins').mockImplementation(() => new Promise((resolve) => (found = resolve)));
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    const tap = async () => {
      fireEvent.click(screen.getByTestId('profile-badge'));
      fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
      const row = screen.getByRole('button', { name: /^Sign out.*Working…$/ });
      expect(row).toHaveAttribute('aria-busy', 'true');
      fireEvent.click(row);
    };
    await tap();
    await waitFor(() => expect(look).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(document, { key: 'Escape' });
    await act(async () => found({ crewIds: [], timer: false }));
    expect(screen.queryByRole('dialog', { name: 'Sign out' })).toBeNull();

    await tap();
    await waitFor(() => expect(look).toHaveBeenCalledTimes(2));
    await act(async () => found({ crewIds: [], timer: false }));
    const question = await screen.findByRole('dialog', { name: 'Sign out' });
    expect(screen.getByTestId('profile-badge')).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(question).toContainElement(document.activeElement as HTMLElement));
    look.mockRestore();
  });

  it('gives the avatar trigger a pressed state', () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    expect(screen.getByTestId('profile-badge')).toHaveClass('press-scale');
  });

  it('hands focus back to the badge at once on Escape, while the panel is still leaving', async () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    const badge = screen.getByTestId('profile-badge');
    badge.focus();
    fireEvent.click(badge);
    const panel = await screen.findByRole('dialog');
    await waitFor(() => expect(panel).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(badge).toHaveFocus();
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveAttribute('inert');
    expect(panel).toHaveAttribute('data-state', 'closed');
  });

  it('focuses the panel itself, so a short panel opens at the name and not at its first button', async () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    fireEvent.click(screen.getByTestId('profile-badge'));
    const panel = await screen.findByRole('dialog');
    await waitFor(() => expect(panel).toHaveFocus());
  });

  it('closes the menu, and the sign-out question, when Back changes the page', async () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    const badge = screen.getByTestId('profile-badge');
    fireEvent.click(badge);
    await screen.findByRole('dialog');
    act(() => closeForPageBack());
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(badge);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('dialog', { name: /sign out/i }, { timeout: 5000 });
    act(() => closeForPageBack());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /sign out/i })).toBeNull());
  });

  it('keeps the menu dialog out of any role=button backdrop', async () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    fireEvent.click(screen.getByTestId('profile-badge'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.closest('[role="button"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});
