import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useAuthStore } from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useAnnouncementStore } from '@festie/shared/stores/announcementStore';
import VerifyEmailBanner from './VerifyEmailBanner';

const resendVerification = vi.fn();
const setUser = (user: unknown) =>
  useAuthStore.setState({ user: user as never, resendVerification } as never);

describe('VerifyEmailBanner', () => {
  beforeEach(() => {
    resendVerification.mockReset().mockResolvedValue(undefined);
    useUIStore.setState({ verifyBannerDismissed: false, verificationSent: null });
    useAnnouncementStore.setState({ items: [], dismissed: [] } as never);
    setUser({ id: 'u1', email: 'a@b.co', emailVerified: false });
  });

  it('renders nothing for a verified user', () => {
    setUser({ id: 'u1', email: 'a@b.co', emailVerified: true });
    render(<VerifyEmailBanner />);
    expect(screen.queryByTestId('verify-email-banner')).toBeNull();
  });

  it('calls resendVerification and confirms the send', async () => {
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }));
    await waitFor(() => expect(resendVerification).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Link sent to a@b.co/)).toBeInTheDocument();
  });

  it('waits out the shared cooldown after a send from another control', () => {
    useUIStore.setState({ verificationSent: { email: 'a@b.co', at: Date.now() } });
    render(<VerifyEmailBanner />);
    const button = screen.getByRole('button', { name: 'Send link' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(resendVerification).not.toHaveBeenCalled();
  });

  it('keeps the keyboard focus through the send and the wait after it', async () => {
    resendVerification.mockImplementation(async () => {
      useUIStore.setState({ verificationSent: { email: 'a@b.co', at: Date.now() } });
    });
    render(<VerifyEmailBanner />);
    const button = screen.getByRole('button', { name: 'Send link' });
    button.focus();
    fireEvent.click(button);
    expect(button).toHaveFocus();
    await screen.findByText(/Link sent to a@b.co/);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('describes the waiting button with the same words until the wait ends', () => {
    vi.useFakeTimers();
    try {
      useUIStore.setState({ verificationSent: { email: 'a@b.co', at: Date.now() } });
      render(<VerifyEmailBanner />);
      const button = screen.getByRole('button', { name: 'Send link' });
      const heard = new Set<string | null>();
      for (let second = 0; second < 30; second += 1) {
        heard.add(button.getAttribute('title'));
        act(() => void vi.advanceTimersByTime(1000));
      }
      expect([...heard]).toEqual(['Available again within 30 seconds']);
      expect(button).not.toHaveAttribute('aria-disabled');
      expect(button).not.toHaveAttribute('title');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a failed send as an alert and offers Try again', async () => {
    resendVerification.mockRejectedValue(new Error('boom'));
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('wraps both buttons together, so Dismiss never drops to its own row', () => {
    render(<VerifyEmailBanner />);
    const group = screen.getByRole('button', { name: 'Dismiss' }).parentElement!;
    expect(group).toContainElement(screen.getByRole('button', { name: 'Send link' }));
    expect(group).toHaveClass('ml-auto');
    expect(group.parentElement).toHaveClass('flex-wrap');
    expect(screen.getByRole('status')).toHaveClass('min-w-[8rem]');
  });

  it('drops the mail icon on phones but never the error icon', async () => {
    resendVerification.mockRejectedValue(new Error('boom'));
    const { container } = render(<VerifyEmailBanner />);
    expect(container.querySelector('svg')).toHaveClass('max-sm:hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }));
    await screen.findByRole('alert');
    expect(container.querySelector('svg')).not.toHaveClass('max-sm:hidden');
  });

  it('hides after dismiss', () => {
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('verify-email-banner')).toBeNull();
  });

  it('waits while an announcement banner is showing', () => {
    useAnnouncementStore.setState({
      items: [{ id: 'a1', festivalId: 'f1', severity: 'info', title: 'Gates', body: 'Doors at 2 PM.', screen: 'map', sentAt: '2026-11-01T10:00:00Z' }],
    } as never);
    render(<VerifyEmailBanner />);
    expect(screen.queryByTestId('verify-email-banner')).toBeNull();
  });
});
