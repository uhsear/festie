import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let mockSearch: { token?: string } = { token: 'a'.repeat(64) };
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mockSearch,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const mockVerifyEmail = vi.fn();
let mockUser: { username: string } | null = null;
vi.mock('@festie/shared', () => ({
  useAuthStore: { getState: () => ({ verifyEmail: mockVerifyEmail, user: mockUser }) },
}));

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import VerifyEmailPage from './verify-email';

describe('VerifyEmailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = { token: 'a'.repeat(64) };
    mockUser = null;
  });

  it('does not consume the token until the button is pressed', async () => {
    render(<VerifyEmailPage />);
    expect(mockVerifyEmail).not.toHaveBeenCalled();
    mockVerifyEmail.mockResolvedValue({ email: 'a@b.co', sessionsRevoked: false });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my email' }));
    expect(mockVerifyEmail).toHaveBeenCalledWith('a'.repeat(64));
    expect(await screen.findByText('Email confirmed')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Festie' }).getAttribute('href')).toBe('/');
  });

  it('tells the person to sign in again when the login address moved', async () => {
    mockVerifyEmail.mockResolvedValue({ email: 'a@b.co', sessionsRevoked: true });
    render(<VerifyEmailPage />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my email' }));
    expect(await screen.findByText('Email changed')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to sign in' }).getAttribute('href')).toBe('/login');
  });

  it('shows the expired view for a dead link', async () => {
    const { ApiClientError } = await import('@festie/shared/services/api');
    mockVerifyEmail.mockRejectedValue(new ApiClientError('expired', 400, 'INVALID_INPUT'));
    render(<VerifyEmailPage />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my email' }));
    expect(await screen.findByText('This confirmation link has expired')).toBeTruthy();
  });

  it('says the address is taken, not that the link expired, on a 409', async () => {
    const { ApiClientError } = await import('@festie/shared/services/api');
    mockVerifyEmail.mockRejectedValue(new ApiClientError('That address is now in use by another account.', 409, 'CONFLICT'));
    render(<VerifyEmailPage />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my email' }));
    expect(await screen.findByText('Address already in use')).toBeTruthy();
    expect(screen.getByText('That address is now in use by another account.')).toBeTruthy();
    expect(screen.queryByText('This confirmation link has expired')).toBeNull();
  });

  it('leaves the focus alone on the question, then moves it to what is new: the wait, then the answer', async () => {
    let finish!: (value: { email: string; sessionsRevoked: boolean }) => void;
    mockVerifyEmail.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<VerifyEmailPage />);
    expect(document.activeElement).toBe(document.body);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my email' }));
    const wait = screen.getByRole('status');
    expect(wait).toHaveTextContent('Confirming your email');
    expect(document.activeElement).toHaveAttribute('data-focus-sink');
    expect(document.activeElement).toContainElement(wait);
    expect(screen.queryByRole('button')).toBeNull();

    finish({ email: 'a@b.co', sessionsRevoked: false });
    const answer = await screen.findByText('Your email is confirmed. You can keep using Festie.');
    // The text is there before the effect that moves the focus has run.
    await waitFor(() => expect(document.activeElement).toBe(answer));
    expect(answer).toHaveAttribute('data-focus-sink');
  });

  it('keeps the question after a failed request, puts the focus on the alert, and clears it on the next try', async () => {
    const { ApiClientError } = await import('@festie/shared/services/api');
    mockVerifyEmail.mockRejectedValueOnce(new ApiClientError('bad gateway', 502, 'UNKNOWN'));
    const user = userEvent.setup();
    render(<VerifyEmailPage />);
    await user.click(screen.getByRole('button', { name: 'Confirm my email' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Something went wrong on our side. Try again in a minute.');
    expect(document.activeElement).toBe(alert);
    expect(alert).toHaveAttribute('data-focus-sink');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Confirm your email');
    expect(screen.queryByText('This confirmation link has expired')).toBeNull();

    mockVerifyEmail.mockResolvedValue({ email: 'a@b.co', sessionsRevoked: false });
    await user.click(screen.getByRole('button', { name: 'Confirm my email' }));
    expect(await screen.findByText('Email confirmed')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mockVerifyEmail).toHaveBeenCalledTimes(2);
  });

  it('shows the expired view when the link has no token', () => {
    mockSearch = {};
    render(<VerifyEmailPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This confirmation link has expired');
    expect(document.activeElement).toBe(screen.getByText(/Confirmation links work once/));
    expect(screen.getByText(/Confirmation links work once/)).toHaveAttribute('data-focus-sink');
  });

  it.each([[null], [{ username: 'sam' }]])('ends with one row of legal links, for a guest and for a signed-in user (%o)', (user) => {
    mockUser = user;
    render(<VerifyEmailPage />);
    expect(screen.getAllByRole('contentinfo', { name: 'Legal and help' })).toHaveLength(1);
  });

  it('sends a guest on a dead link to sign in', () => {
    mockSearch = {};
    render(<VerifyEmailPage />);
    expect(screen.getByRole('link', { name: 'Back to sign in' }).getAttribute('href')).toBe('/login');
  });

  it('sends a signed-in user on a dead link into the app', () => {
    mockSearch = {};
    mockUser = { username: 'sam' };
    render(<VerifyEmailPage />);
    expect(screen.getByRole('link', { name: 'Open Festie' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('link', { name: 'Back to sign in' })).toBeNull();
  });
});
