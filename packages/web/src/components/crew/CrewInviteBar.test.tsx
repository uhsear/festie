import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCrewStore } from '@festie/shared/stores';

const { toastMock, toastErrorMock } = vi.hoisted(() => ({ toastMock: vi.fn(), toastErrorMock: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: toastMock, toastError: toastErrorMock }) }));
vi.mock('./InviteQRDialog', () => ({ default: () => null }));

import CrewInviteBar from './CrewInviteBar';

const future = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
const past = () => new Date(Date.now() - 1000).toISOString();

function renderBar(props: Partial<React.ComponentProps<typeof CrewInviteBar>> = {}) {
  return render(
    <CrewInviteBar
      inviteCode="K7XQ2M"
      crewId="c1"
      crewName="Sunset Squad"
      isOwner={false}
      expiresAt={future()}
      {...props}
    />,
  );
}

describe('CrewInviteBar', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });

  it('labels the copy button "Copy link"', () => {
    renderBar();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
  });

  it('shows Copied only after the clipboard write succeeds', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(screen.getByText('Invite link copied').closest('[role="status"]')).not.toBeNull();
  });

  it('shows the link in a toast when the clipboard write fails', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true });
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('/join/K7XQ2M'), 'error', 10000),
    );
    expect(screen.queryByText('Copied')).toBeNull();
  });

  it('hides regenerate from a non-owner and shows it to the owner', () => {
    const { unmount } = renderBar();
    expect(screen.queryByRole('button', { name: 'Replace invite code' })).toBeNull();
    unmount();
    renderBar({ isOwner: true });
    expect(screen.getByRole('button', { name: 'Replace invite code' })).toBeInTheDocument();
  });

  it('asks with the same words as the button before it replaces the code', () => {
    renderBar({ isOwner: true });
    fireEvent.click(screen.getByRole('button', { name: 'Replace invite code' }));
    expect(screen.getByText('Replace invite code?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
  });

  it('says the crew is full at the cap and keeps the code visible', () => {
    renderBar({ memberCount: 30, maxMembers: 30, isOwner: true });
    expect(screen.getByText('Crew is full. Remove a member to invite.')).toBeInTheDocument();
    expect(screen.getByText('K7XQ2M')).toBeInTheDocument();
  });

  it('tells a member to ask the owner when the crew is full', () => {
    renderBar({ memberCount: 30, maxMembers: 30, isOwner: false });
    expect(screen.getByText('Crew is full. Ask the owner to make room.')).toBeInTheDocument();
    expect(screen.queryByText('Crew is full. Remove a member to invite.')).not.toBeInTheDocument();
  });

  it('stays quiet below the cap', () => {
    renderBar({ memberCount: 29, maxMembers: 30 });
    expect(screen.queryByText('Crew is full. Remove a member to invite.')).not.toBeInTheDocument();
  });

  it('shows the QR button to a non-owner', () => {
    renderBar();
    expect(screen.getByRole('button', { name: 'Show QR code' })).toBeInTheDocument();
  });

  it('puts the crew name in the share text', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    renderBar();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Share invite link' }));
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('Sunset Squad'),
        url: expect.stringContaining('/join/K7XQ2M'),
      }),
    );
  });

  it('tells a non-owner to ask the owner when the invite expired', () => {
    renderBar({ expiresAt: past() });
    expect(screen.getByText('Expired. Ask the crew owner for a new link.')).toBeInTheDocument();
  });

  it('keeps the plain Expired text for the owner', () => {
    renderBar({ expiresAt: past(), isOwner: true });
    expect(screen.getByText('Expired')).toBeInTheDocument();
  });

  describe('lock crew', () => {
    const setCrewLocked = vi.fn();
    const seed = (inviteLocked: boolean) => {
      setCrewLocked.mockReset().mockResolvedValue({});
      toastMock.mockClear();
      useCrewStore.setState({ activeCrew: { id: 'c1', inviteLocked } as never, setCrewLocked });
    };
    afterEach(() => useCrewStore.setState({ activeCrew: null }));

    it('shows the switch only to the owner, with an accessible name', () => {
      seed(false);
      const { unmount } = renderBar();
      expect(screen.queryByRole('switch')).toBeNull();
      unmount();
      renderBar({ isOwner: true });
      expect(screen.getByRole('switch', { name: 'Lock crew' })).toBeInTheDocument();
    });

    it('locks through the store and toasts', async () => {
      seed(false);
      renderBar({ isOwner: true });
      await userEvent.setup().click(screen.getByRole('switch', { name: 'Lock crew' }));
      expect(setCrewLocked).toHaveBeenCalledWith('c1', true);
      await vi.waitFor(() => expect(toastMock).toHaveBeenCalledWith('Crew locked', 'success'));
    });

    it('toasts the failure fallback when the change fails', async () => {
      seed(false);
      const err = new Error('offline');
      setCrewLocked.mockRejectedValue(err);
      renderBar({ isOwner: true });
      await userEvent.setup().click(screen.getByRole('switch', { name: 'Lock crew' }));
      await vi.waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith(err, "Couldn't change the lock. Try again."));
    });

    it('tells members the crew is locked', () => {
      seed(true);
      renderBar();
      expect(screen.getByRole('status')).toHaveTextContent('Locked. Not taking new members.');
    });

    it('gives the owner the hint for the current state and never the member line', () => {
      seed(false);
      const { unmount } = renderBar({ isOwner: true });
      expect(screen.getByText('Stops new people joining with the invite.')).toBeInTheDocument();
      expect(screen.queryByText('Locked. Not taking new members.')).toBeNull();
      unmount();
      seed(true);
      renderBar({ isOwner: true });
      expect(screen.getByText('No one new can join. Turn off to let them in.')).toBeInTheDocument();
      expect(screen.queryByText('Locked. Not taking new members.')).toBeNull();
    });
  });
});
