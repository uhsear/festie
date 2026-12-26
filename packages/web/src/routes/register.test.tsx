import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock dependencies
const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockSearch: { next?: string } = {};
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
    register: vi.fn(),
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

const mockHandoff = vi.hoisted(() => ({
  prefetchFestivalList: vi.fn(),
  startSignedInHandoff: vi.fn(),
  readSignupRef: () => sessionStorage.getItem('festie-ref') ?? undefined,
}));
vi.mock('../hooks/useFestivalLoader', () => mockHandoff);

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import RegisterPage from './register';
import { useAuth } from '@festie/shared';

async function fillValid(user: ReturnType<typeof userEvent.setup>, opts: { email?: string } = {}) {
  await user.type(screen.getByLabelText('Username'), 'alice');
  await user.type(screen.getByLabelText('Password'), 'mosh-pit-2026');
  fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1995-01-01' } });
  if (opts.email !== '') await user.type(screen.getByLabelText('Email'), opts.email ?? 'a@b.co');
  await user.click(screen.getByRole('checkbox'));
}

describe('RegisterPage', () => {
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

  it('renders the FESTIE logo', () => {
    render(<RegisterPage />);
    expect(screen.getByText('FESTIE')).toBeInTheDocument();
  });

  it('renders the tagline', () => {
    render(<RegisterPage />);
    expect(screen.getByText('Plan your sets. Sync with your crew.')).toBeInTheDocument();
  });

  it('renders Login and Create account tabs', () => {
    render(<RegisterPage />);
    // Both auth-method segments are nav links now; "Create account" also appears
    // on the submit button, so scope to the link role.
    expect(screen.getByRole('link', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('renders all form fields', () => {
    render(<RegisterPage />);
    expect(screen.getByLabelText('Username')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByLabelText('Confirm password')).not.toBeInTheDocument();
    expect(screen.getByText('You must be 18 or older')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
  });

  it('shows the strength meter as the password is typed', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await user.type(screen.getByLabelText('Password'), 'Abcdefgh1!');
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Strong');
  });

  it('renders TOS checkbox and links', () => {
    render(<RegisterPage />);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByText(/I agree to the/)).toBeInTheDocument();
    expect(screen.getByText('Terms of Service')).toBeInTheDocument();
    expect(screen.getByText('Privacy Policy')).toBeInTheDocument();
  });

  it('renders the Create account button', () => {
    render(<RegisterPage />);
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
  });

  it('shows every field error at once on empty submit, each tied to its field', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent);
    expect(alerts).toEqual(
      expect.arrayContaining([
        'Username is required',
        'Password is required',
        'Date of birth is required',
        'Accept the Terms of Service and Privacy Policy to continue',
      ]),
    );
    const username = screen.getByLabelText('Username');
    expect(username).toHaveAttribute('aria-invalid', 'true');
    expect(username.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(username.getAttribute('aria-describedby')!.split(' ')[0]!)).toHaveTextContent('Username is required');
    expect(screen.getByLabelText('Date of birth')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-describedby', 'authTos-error');
  });

  it('moves focus to the first invalid field', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    await user.type(screen.getByLabelText('Username'), 'alice');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  it('shows "Password must be at least 8 characters" for short password', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Password must be at least 8 characters')).toBeInTheDocument();
  });

  it('caps the date-of-birth picker at the local date, not the UTC date', () => {
    const previousTz = process.env.TZ;
    // UTC is the CI default, where the local and UTC dates match and the old bug cannot show.
    process.env.TZ = 'America/Los_Angeles';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 23, 30));
    try {
      render(<RegisterPage />);
      expect(screen.getByLabelText('Date of birth')).toHaveAttribute('max', '2026-06-15');
    } finally {
      vi.useRealTimers();
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  it('rejects an under-18 date of birth', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    const year = new Date().getFullYear() - 10;
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: `${year}-01-01` } });
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('You must be at least 18 to use Festie')).toBeInTheDocument();
  });

  it('clears a field error once the user edits that field', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Username is required')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Username'), 'a');
    expect(screen.queryByText('Username is required')).not.toBeInTheDocument();
  });

  it('puts a username server error on the username field, not the form alert', async () => {
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn().mockRejectedValue(new Error('Username already taken')),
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const username = screen.getByLabelText('Username');
    await waitFor(() => expect(username).toHaveAttribute('aria-invalid', 'true'));
    const described = username.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id));
    expect(described.some((el) => el?.textContent === 'Username already taken')).toBe(true);
    expect(username).toHaveFocus();
  });

  it('shows a non-field server error in the form alert', async () => {
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn().mockRejectedValue(new Error('Maximum users reached')),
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Maximum users reached');
  });

  it('shows the username rule when the field loses focus', async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);
    await user.type(screen.getByLabelText('Username'), 'a');
    await user.tab();
    expect(screen.getByText('Use 2 to 30 letters, numbers, spaces, hyphens or underscores.')).toBeInTheDocument();
  });

  it('blocks submit with an empty email', async () => {
    const mockRegister = vi.fn();
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: mockRegister,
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
    render(<RegisterPage />);
    await fillValid(user, { email: '' });
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Email is required to reset your password later.')).toBeInTheDocument();
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('toasts the verification notice with the email when one was sent', async () => {
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn().mockResolvedValue({ emailVerificationSent: true }),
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(mockToast).toHaveBeenCalled());
    expect(mockToast.mock.calls[0]![0]).toContain('a@b.co');
    expect(mockToast.mock.calls[0]![1]).toBe('success');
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
    render(<RegisterPage />);
    expect(screen.getByText('Creating account…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Creating account…/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('checkbox')).toBeDisabled();
  });

  async function submitRegister() {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn().mockResolvedValue({ emailVerificationSent: false }),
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
  }

  it('links Terms and Privacy to their own pages', () => {
    render(<RegisterPage />);
    expect(screen.getByRole('link', { name: /^Terms of Service/ })).toHaveAttribute('href', '/terms.html');
    expect(screen.getByRole('link', { name: /^Privacy Policy/ })).toHaveAttribute('href', '/privacy.html');
  });

  it('gives the next path to the company buttons', () => {
    mockSearch = { next: '/set/abc' };
    render(<RegisterPage />);
    expect(mockProviderButtons.mock.calls.at(-1)![0]).toEqual({ mode: 'signin', next: '/set/abc' });
  });

  it('returns to the next path after sign-up', async () => {
    mockSearch = { next: '/set/abc' };
    await submitRegister();
    expect(mockNavigate).toHaveBeenCalledWith({ href: '/set/abc' });
  });

  it('goes to /cards after sign-up without a next path', async () => {
    await submitRegister();
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' });
  });

  it('starts the festival and crew handoff once sign-up succeeds, before it navigates', async () => {
    const order: string[] = [];
    mockHandoff.startSignedInHandoff.mockImplementationOnce(() => order.push('handoff'));
    mockNavigate.mockImplementationOnce(async () => {
      order.push('navigate');
    });
    await submitRegister();
    expect(order).toEqual(['handoff', 'navigate']);
  });

  it('does not start the handoff when sign-up fails', async () => {
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: vi.fn().mockRejectedValue(new Error('Maximum users reached')),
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByRole('alert');
    expect(mockHandoff.startSignedInHandoff).not.toHaveBeenCalled();
  });

  describe('festival list prefetch', () => {
    it('does not run on load, so nothing is requested ahead of the load event', () => {
      render(<RegisterPage />);
      expect(mockHandoff.prefetchFestivalList).not.toHaveBeenCalled();
    });

    it.each(['Username', 'Email', 'Password'])('starts when the visitor focuses the %s field', async (label) => {
      const user = userEvent.setup();
      render(<RegisterPage />);
      await user.click(screen.getByLabelText(label));
      expect(mockHandoff.prefetchFestivalList).toHaveBeenCalled();
    });
  });

  it('calls register on valid submit', async () => {
    const mockRegister = vi.fn().mockResolvedValue({ emailVerificationSent: false });
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: mockRegister,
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(mockRegister).toHaveBeenCalledWith({
      username: 'alice',
      password: 'mosh-pit-2026',
      dateOfBirth: '1995-01-01',
      tosAccepted: true,
      email: 'a@b.co',
    });
  });

  it('sends the ?ref= source stored on this visit', async () => {
    sessionStorage.setItem('festie-ref', 'tiktok');
    const mockRegister = vi.fn().mockResolvedValue({ emailVerificationSent: false });
    vi.mocked(useAuth).mockReturnValue({
      login: vi.fn(),
      register: mockRegister,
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
    render(<RegisterPage />);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(mockRegister).toHaveBeenCalledWith(expect.objectContaining({ ref: 'tiktok' }));
    sessionStorage.removeItem('festie-ref');
  });
});
