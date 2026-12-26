import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';

const mockChangeEmail = vi.fn();
const mockResend = vi.fn();
const mockCheckSession = vi.fn();
let authState: Record<string, unknown>;

vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(authState), {
    getState: () => authState,
  }),
}));
vi.mock('@festie/shared/services/api', () => ({
  mapErrorToUserMessage: (_e: unknown, fallback: string) => fallback,
}));
const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast }),
}));
let identities: { hasPassword: boolean; identities: { provider: string }[] } | undefined;
vi.mock('../../hooks/useIdentities', () => ({ useIdentities: () => ({ data: identities }) }));
const mockAsk = vi.fn();
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ ask: mockAsk, reauthDialog: null }) }));
const mockWithReauth = vi.fn();
vi.mock('@festie/shared/services/admin', () => ({
  withReauth: (run: () => Promise<unknown>, ask: unknown) => mockWithReauth(run, ask),
}));
let submitted = 'new@x.us';
const form = vi.hoisted(() => ({ fail: false }));
vi.mock('../layout/ChangeEmailModal', () => {
  if (form.fail) throw new Error('chunk failed');
  return {
    default: ({ onSubmit, needsPassword, pendingEmail }: { onSubmit: (e: string, p?: string) => Promise<void>; needsPassword: boolean; pendingEmail?: string | null }) => (
      <button data-pending={pendingEmail} onClick={() => onSubmit(submitted, needsPassword ? 'pw' : undefined)}>submit-change</button>
    ),
  };
});

import { onLazyLoadFailed } from '../../lib/lazyMount';
import EmailSection from './EmailSection';

function setAuth(user: Record<string, unknown>) {
  authState = { user, changeEmail: mockChangeEmail, resendVerification: mockResend, checkSession: mockCheckSession };
}

beforeEach(() => {
  vi.clearAllMocks();
  useUIStore.setState({ verificationSent: null });
  submitted = 'new@x.us';
  identities = { hasPassword: true, identities: [] };
  mockWithReauth.mockImplementation((run: () => Promise<unknown>) => run());
  mockChangeEmail.mockResolvedValue('Check it');
  mockResend.mockResolvedValue(undefined);
  mockCheckSession.mockResolvedValue(undefined);
});

describe('EmailSection', () => {
  // Keep this first: the form stays loaded for the rest of the file.
  it('says so when the change form does not load, and opens it on the next tap', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const told = vi.fn();
    const stop = onLazyLoadFailed(told);
    form.fail = true;
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true });
    render(<EmailSection />);
    const change = screen.getByRole('button', { name: ACCOUNT_COPY.emailChange });
    await userEvent.click(change);
    await waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('submit-change')).not.toBeInTheDocument();
    form.fail = false;
    await userEvent.click(change);
    expect(await screen.findByText('submit-change')).toBeInTheDocument();
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    logged.mockRestore();
  });

  it('shows Resend only for an unverified email', () => {
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: false });
    const { unmount } = render(<EmailSection />);
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.verifySendA11y })).toBeInTheDocument();
    unmount();
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true });
    render(<EmailSection />);
    expect(screen.queryByRole('button', { name: ACCOUNT_COPY.verifySendA11y })).not.toBeInTheDocument();
  });

  it('waits out the shared cooldown after a send from another control', async () => {
    useUIStore.setState({ verificationSent: { email: 'a@x.us', at: Date.now() } });
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: false });
    render(<EmailSection />);
    const button = screen.getByRole('button', { name: ACCOUNT_COPY.verifySendA11y });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(ACCOUNT_COPY.verifyCooldownA11y(30));
    await userEvent.click(button);
    expect(mockResend).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
  });

  it('toasts why a resend failed', async () => {
    mockResend.mockRejectedValue('offline');
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: false });
    render(<EmailSection />);
    await userEvent.click(screen.getByRole('button', { name: ACCOUNT_COPY.verifySendA11y }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Could not resend verification email. Try again.', 'error'));
  });

  it('shows Add email with no address', () => {
    setAuth({ id: 'u1' });
    render(<EmailSection />);
    expect(screen.getByText(ACCOUNT_COPY.emailNotSet)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: ACCOUNT_COPY.emailAdd })).toBeInTheDocument();
  });

  it('opens the modal and calls changeEmail, toasting the server message', async () => {
    const user = userEvent.setup();
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true });
    render(<EmailSection />);
    await user.click(screen.getByRole('button', { name: ACCOUNT_COPY.emailChange }));
    await user.click(screen.getByText('submit-change'));
    await waitFor(() => expect(mockChangeEmail).toHaveBeenCalledWith('new@x.us', 'pw'));
    expect(mockToast).toHaveBeenCalledWith('Check it', 'success');
    await waitFor(() => expect(mockCheckSession).toHaveBeenCalled());
  });

  it('sends no password for a provider-only account and confirms through withReauth', async () => {
    const user = userEvent.setup();
    identities = { hasPassword: false, identities: [{ provider: 'google' }] };
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true });
    render(<EmailSection />);
    await user.click(screen.getByRole('button', { name: ACCOUNT_COPY.emailChange }));
    await user.click(screen.getByText('submit-change'));
    await waitFor(() => expect(mockChangeEmail).toHaveBeenCalledWith('new@x.us'));
    expect(mockWithReauth).toHaveBeenCalledWith(expect.any(Function), mockAsk);
    expect(mockToast).toHaveBeenCalledWith('Check it', 'success');
  });

  it('tells the change form about a pending address', async () => {
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true, pendingEmail: 'new@x.us' });
    render(<EmailSection />);
    await userEvent.click(screen.getByRole('button', { name: ACCOUNT_COPY.emailChange }));
    expect(screen.getByText('submit-change')).toHaveAttribute('data-pending', 'new@x.us');
  });

  it('says how to cancel a pending change, and that sending the current address did', async () => {
    submitted = 'A@x.us';
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true, pendingEmail: 'new@x.us' });
    render(<EmailSection />);
    expect(screen.getByText(ACCOUNT_COPY.emailPendingCancel)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: ACCOUNT_COPY.emailChange }));
    await userEvent.click(screen.getByText('submit-change'));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Email change cancelled.', 'success'));
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it('shows the pending address until it is confirmed', () => {
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true, pendingEmail: 'new@x.us' });
    const { unmount } = render(<EmailSection />);
    expect(screen.getByText(ACCOUNT_COPY.emailPending('new@x.us'))).toBeInTheDocument();
    unmount();
    setAuth({ id: 'u1', email: 'a@x.us', emailVerified: true, pendingEmail: null });
    render(<EmailSection />);
    expect(screen.queryByText(/Waiting for you to confirm/)).not.toBeInTheDocument();
  });
});
