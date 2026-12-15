import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useAuthStore } from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import VerifyEmailBanner from './VerifyEmailBanner';

const resendVerification = vi.fn();
const setUser = (user: unknown) =>
  useAuthStore.setState({ user: user as never, resendVerification } as never);

describe('VerifyEmailBanner', () => {
  beforeEach(() => {
    resendVerification.mockReset().mockResolvedValue(undefined);
    useUIStore.setState({ verifyBannerDismissed: false });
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

  it('shows a failed send as an alert and offers Try again', async () => {
    resendVerification.mockRejectedValue(new Error('boom'));
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('hides after dismiss', () => {
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('verify-email-banner')).toBeNull();
  });
});
