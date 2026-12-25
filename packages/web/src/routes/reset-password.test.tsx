import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockSearch: { token?: string } = { token: 'a'.repeat(64) };
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useSearch: () => mockSearch,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const mockResetPassword = vi.fn();
vi.mock('@festie/shared', () => ({
  useAuthStore: { getState: () => ({ resetPassword: mockResetPassword }) },
}));

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import ResetPasswordPage from './reset-password';

async function fill(user: ReturnType<typeof userEvent.setup>, password: string, confirm: string) {
  await user.type(screen.getByLabelText('New password'), password);
  await user.type(screen.getByLabelText('Confirm new password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Reset password' }));
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = { token: 'a'.repeat(64) };
  });

  it('blocks mismatched passwords without calling resetPassword', async () => {
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await fill(user, 'N3wStr0ng!Pw22', 'Other!Str0ng77');
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });

  it('moves focus to the first invalid field', async () => {
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(screen.getByLabelText('New password')).toHaveFocus();
  });

  it('moves focus to the confirm field when only it is wrong', async () => {
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await fill(user, 'N3wStr0ng!Pw22', 'Other!Str0ng77');
    expect(screen.getByLabelText('Confirm new password')).toHaveFocus();
  });

  it('shows the strength meter for the new password', async () => {
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await user.type(screen.getByLabelText('New password'), 'abc');
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Too short');
  });

  it('navigates to /login with the reset flag on success', async () => {
    mockResetPassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await fill(user, 'N3wStr0ng!Pw22', 'N3wStr0ng!Pw22');
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { reset: true }, replace: true }),
    );
    expect(mockResetPassword).toHaveBeenCalledWith({
      token: 'a'.repeat(64),
      newPassword: 'N3wStr0ng!Pw22',
      confirmPassword: 'N3wStr0ng!Pw22',
    });
  });

  it('shows the expired panel when the server says the link expired', async () => {
    mockResetPassword.mockRejectedValue(
      Object.assign(new Error('expired'), { name: 'ApiClientError', status: 400, code: 'TOKEN_EXPIRED' }),
    );
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await fill(user, 'N3wStr0ng!Pw22', 'N3wStr0ng!Pw22');
    expect(await screen.findByRole('heading', { level: 1, name: 'This link has expired' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password');
  });

  it('shows the dead-link page at once when there is no token, and does not call it expired', () => {
    mockSearch = {};
    render(<ResetPasswordPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("This link doesn't work");
    const words = screen.getByText('A reset link works once, for 1 hour.').closest('[data-focus-sink]');
    expect(words).toHaveFocus();
    expect(document.body).not.toHaveTextContent(/expired/i);
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  });

  it('shows a policy error under the New password field', async () => {
    mockResetPassword.mockRejectedValue(
      Object.assign(new Error('That password is too common — please choose something harder to guess'), {
        name: 'ApiClientError',
        status: 400,
        code: 'INVALID_INPUT',
      }),
    );
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await fill(user, 'N3wStr0ng!Pw22', 'N3wStr0ng!Pw22');
    const field = screen.getByLabelText('New password');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    const target = document.getElementById(field.getAttribute('aria-describedby')!.split(' ')[0]!);
    expect(target).toHaveTextContent('That password is too common');
    await waitFor(() => expect(field).toHaveFocus(), { timeout: 3000 });
  });

  it('blocks a common password on the client before calling resetPassword', async () => {
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await fill(user, 'password123', 'password123');
    expect(await screen.findByText(/That password is too common/)).toBeInTheDocument();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });
});
