import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock dependencies
const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockSearch: { next?: string; reset?: true; expired?: true } = {};
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useSearch: () => mockSearch,
  Link: ({ to, children, search: _search, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@festie/shared', () => ({
  useAuth: vi.fn(() => ({
    login: vi.fn(),
    isLoading: false,
    error: null,
  })),
}));

const mockToast = vi.fn();
vi.mock('../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast }),
}));

const mockProviderButtons = vi.hoisted(() => vi.fn((_props: { mode: string; next?: string }) => null));
vi.mock('../components/auth/ProviderButtons', () => ({ default: mockProviderButtons }));

const mockHandoff = vi.hoisted(() => ({ prefetchFestivalList: vi.fn(), startSignedInHandoff: vi.fn() }));
vi.mock('../hooks/useFestivalLoader', () => mockHandoff);

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import LoginPage from './login';
import { useAuth } from '@festie/shared';

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = {};
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: false,
      error: null,
    });
  });

  it('names the page with a Sign in heading, not only the wordmark', () => {
    render(<LoginPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sign in');
  });

  it('renders the FESTIE logo', () => {
    render(<LoginPage />);
    expect(screen.getByText('FESTIE')).toBeInTheDocument();
  });

  it('renders the tagline', () => {
    render(<LoginPage />);
    expect(screen.getByText('Plan your sets. Sync with your crew.')).toBeInTheDocument();
  });

  it('renders Sign in and Create account tabs', () => {
    render(<LoginPage />);
    // Both auth-method segments are nav links now; "Sign in" also appears on the
    // submit button, so scope to the link role.
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create account' })).toBeInTheDocument();
  });

  it('renders username and password inputs', () => {
    render(<LoginPage />);
    expect(screen.getByLabelText('Username or email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('renders the sign in button', () => {
    render(<LoginPage />);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('renders Forgot password link', () => {
    render(<LoginPage />);
    expect(screen.getByText('Forgot password?')).toBeInTheDocument();
  });

  it('shows both required errors together when submitting with empty fields', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your username or email.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
  });

  it('moves focus to the first invalid field on an empty submit', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Username or email')).toHaveFocus();
  });

  it('moves focus to the password field when only it is empty', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'testuser');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Password')).toHaveFocus();
  });

  it('shows "Password is required" when username is filled but password is empty', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'testuser');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your password.');
  });

  it('shows loading state when isLoading is true', () => {
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: true,
      error: null,
    });
    render(<LoginPage />);
    expect(screen.getByText('Signing in…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Signing in…/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('calls login with username and password on valid submit', async () => {
    const mockLogin = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue({
      login: mockLogin,
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: false,
      error: null,
    });
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockLogin).toHaveBeenCalledWith({ username: 'alice', password: 'secret123' });
  });

  async function submitLogin() {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn().mockResolvedValue(undefined),
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: false,
      error: null,
    });
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
  }

  it('gives the next path to the company buttons', () => {
    mockSearch = { next: '/set/abc' };
    render(<LoginPage />);
    expect(mockProviderButtons.mock.calls.at(-1)![0]).toEqual({ mode: 'signin', next: '/set/abc' });
  });

  it('returns to the next path after sign-in', async () => {
    mockSearch = { next: '/set/abc' };
    await submitLogin();
    expect(mockNavigate).toHaveBeenCalledWith({ href: '/set/abc' });
  });

  it('goes to /cards after sign-in without a next path', async () => {
    await submitLogin();
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('starts the festival and crew handoff once login succeeds, before it navigates', async () => {
    const order: string[] = [];
    mockHandoff.startSignedInHandoff.mockImplementationOnce(() => order.push('handoff'));
    mockNavigate.mockImplementationOnce(async () => {
      order.push('navigate');
    });
    await submitLogin();
    expect(order).toEqual(['handoff', 'navigate']);
  });

  it('does not start the handoff when login fails', async () => {
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn().mockRejectedValue(new Error('Invalid username or password')),
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: false,
      error: null,
    });
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'wrong-pass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');
    expect(mockHandoff.startSignedInHandoff).not.toHaveBeenCalled();
  });

  describe('festival list prefetch', () => {
    it('does not run on load, so nothing is requested ahead of the load event', () => {
      render(<LoginPage />);
      expect(mockHandoff.prefetchFestivalList).not.toHaveBeenCalled();
    });

    it('starts when the visitor focuses the username field', async () => {
      const user = userEvent.setup();
      render(<LoginPage />);
      await user.click(screen.getByLabelText('Username or email'));
      expect(mockHandoff.prefetchFestivalList).toHaveBeenCalled();
    });

    it('starts when the visitor focuses the password field first', async () => {
      const user = userEvent.setup();
      render(<LoginPage />);
      await user.click(screen.getByLabelText('Password'));
      expect(mockHandoff.prefetchFestivalList).toHaveBeenCalled();
    });
  });

  it('shows the server error thrown by login, not the stale hook error', async () => {
    const mockLogin = vi.fn().mockRejectedValue(new Error('Invalid username or password'));
    vi.mocked(useAuth).mockReturnValue({
      login: mockLogin,
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: false,
      error: null,
    });
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'wrong-pass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows the password-changed message when arriving from a reset', () => {
    mockSearch = { reset: true };
    render(<LoginPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Password changed. Sign in with your new password.');
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/login', replace: true }));
  });

  it('explains an expired sign-up link, then clears the param', () => {
    mockSearch = { expired: true };
    render(<LoginPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Sign-up took too long. Start again.');
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/login', replace: true }));
  });

  it('hides the password-changed message otherwise', () => {
    render(<LoginPage />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('links to the schedule for guests', () => {
    render(<LoginPage />);
    expect(screen.getByRole('link', { name: 'Browse without an account' })).toHaveAttribute('href', '/cards');
  });

  it('shows the reactivated toast when login cancelled a deletion', async () => {
    const mockLogin = vi.fn().mockResolvedValue({ reactivated: true });
    vi.mocked(useAuth).mockReturnValue({
      login: mockLogin,
      register: vi.fn(),
      logout: vi.fn(),
      forgotPassword: vi.fn(),
      changePassword: vi.fn(),
      uploadAvatar: vi.fn(),
      removeAvatar: vi.fn(),
      signInWithProvider: vi.fn(),
      completeProviderSignup: vi.fn(),
      isLoading: false,
      error: null,
    });
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('Username or email'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith('Welcome back. Your account deletion was cancelled.', 'success'),
    );
  });
});
