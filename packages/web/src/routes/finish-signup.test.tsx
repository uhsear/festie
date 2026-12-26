import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockState: unknown;
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: mockState }),
  Link: ({ to, children, search: _search, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const mockToast = vi.fn();
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));

const completeProviderSignup = vi.fn();
vi.mock('@festie/shared', () => ({ useAuth: () => ({ completeProviderSignup, isLoading: false }) }));

const mockHandoff = vi.hoisted(() => ({
  startSignedInHandoff: vi.fn(),
  readSignupRef: () => sessionStorage.getItem('festie-ref') ?? undefined,
}));
vi.mock('../hooks/useFestivalLoader', () => mockHandoff);

vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import FinishSignupPage from './finish-signup';
import { ApiClientError } from '@festie/shared/services/api';

const payload = { status: 'needs-signup', signupToken: 'tok', suggestedUsername: 'ada_l', email: 'ada@example.com', name: 'Ada' };

async function fill(user: ReturnType<typeof userEvent.setup>, dob: string) {
  fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: dob } });
  await user.click(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('FinishSignupPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState = payload;
  });

  afterEach(() => sessionStorage.removeItem('festie-ref'));

  it('redirects to /login when there is no router state', async () => {
    mockState = undefined;
    const { container } = render(<FinishSignupPage />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { expired: true }, replace: true }));
    expect(container).toBeEmptyDOMElement();
  });

  it('prefills the username and shows the email read-only', () => {
    render(<FinishSignupPage />);
    expect(screen.getByLabelText('Username')).toHaveValue('ada_l');
    expect(screen.getByDisplayValue('ada@example.com')).toHaveAttribute('readonly');
  });

  it('shows the private-relay note when Apple hid the email', () => {
    mockState = { ...payload, email: null };
    render(<FinishSignupPage />);
    expect(screen.getByDisplayValue('Hidden by Apple')).toBeInTheDocument();
  });

  it('caps the date-of-birth picker at the local date, not the UTC date', () => {
    const previousTz = process.env.TZ;
    // UTC is the CI default, where the local and UTC dates match and the old bug cannot show.
    process.env.TZ = 'America/Los_Angeles';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 23, 30));
    try {
      render(<FinishSignupPage />);
      expect(screen.getByLabelText('Date of birth')).toHaveAttribute('max', '2026-06-15');
    } finally {
      vi.useRealTimers();
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  it('blocks under-18 on the client', async () => {
    const user = userEvent.setup();
    render(<FinishSignupPage />);
    const year = new Date().getFullYear() - 10;
    await fill(user, `${year}-01-01`);
    expect(await screen.findByText('You must be at least 18 to use Festie')).toBeInTheDocument();
    expect(completeProviderSignup).not.toHaveBeenCalled();
  });

  it('refuses a bad username, a missing date and unaccepted Terms, and focuses the first bad field', async () => {
    const user = userEvent.setup();
    render(<FinishSignupPage />);
    const submit = () => user.click(screen.getByRole('button', { name: 'Create account' }));
    await user.clear(screen.getByLabelText('Username'));
    await submit();
    expect(screen.getByText('Username is required')).toBeInTheDocument();
    expect(screen.getByText('Date of birth is required')).toBeInTheDocument();
    expect(screen.getByText('Accept the Terms of Service and Privacy Policy to continue')).toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toHaveFocus();

    await user.type(screen.getByLabelText('Username'), 'a');
    await submit();
    expect(screen.queryByText('Username is required')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toHaveFocus();
    expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true');

    await user.type(screen.getByLabelText('Username'), 'da');
    await submit();
    expect(screen.getByLabelText('Date of birth')).toHaveFocus();

    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-01-01' } });
    await submit();
    expect(screen.getByRole('checkbox')).toHaveFocus();
    expect(screen.getByRole('checkbox')).toHaveAccessibleDescription('Accept the Terms of Service and Privacy Policy to continue');
    expect(completeProviderSignup).not.toHaveBeenCalled();
  });

  it('completes signup and goes to /cards', async () => {
    completeProviderSignup.mockResolvedValue({ emailVerificationSent: false });
    const user = userEvent.setup();
    render(<FinishSignupPage />);
    await fill(user, '1995-01-01');
    await waitFor(() =>
      expect(completeProviderSignup).toHaveBeenCalledWith({
        signupToken: 'tok',
        username: 'ada_l',
        dateOfBirth: '1995-01-01',
        tosAccepted: true,
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' }));
    expect(mockToast).toHaveBeenCalledWith('Account created', 'success', undefined);
  });

  it('toasts the verification notice with the email when one was sent', async () => {
    completeProviderSignup.mockResolvedValue({ emailVerificationSent: true });
    const user = userEvent.setup();
    render(<FinishSignupPage />);
    await fill(user, '1995-01-01');
    await waitFor(() => expect(mockToast).toHaveBeenCalled());
    expect(mockToast.mock.calls[0]?.[0]).toContain('ada@example.com');
    expect(mockToast.mock.calls[0]?.[1]).toBe('success');
  });

  it('starts the festival and crew handoff once the sign-up completes, before it navigates', async () => {
    completeProviderSignup.mockResolvedValue({ emailVerificationSent: false });
    const order: string[] = [];
    mockHandoff.startSignedInHandoff.mockImplementationOnce(() => order.push('handoff'));
    mockNavigate.mockImplementationOnce(async () => {
      order.push('navigate');
    });
    render(<FinishSignupPage />);
    await fill(userEvent.setup(), '1995-01-01');
    await waitFor(() => expect(order).toEqual(['handoff', 'navigate']));
  });

  it('does not start the handoff when the sign-up fails', async () => {
    completeProviderSignup.mockRejectedValue(new ApiClientError('Sign-up took too long. Start again.', 400, 'SIGNUP_EXPIRED'));
    render(<FinishSignupPage />);
    await fill(userEvent.setup(), '1995-01-01');
    await screen.findByText(/Sign-up took too long/);
    expect(mockHandoff.startSignedInHandoff).not.toHaveBeenCalled();
  });

  it('sends the ?ref= source stored on this visit', async () => {
    sessionStorage.setItem('festie-ref', 'share-festival');
    completeProviderSignup.mockResolvedValue({ emailVerificationSent: false });
    const user = userEvent.setup();
    render(<FinishSignupPage />);
    await fill(user, '1995-01-01');
    await waitFor(() =>
      expect(completeProviderSignup).toHaveBeenCalledWith(expect.objectContaining({ ref: 'share-festival' })),
    );
  });

  it('returns to a safe `next` from login, and ignores an unsafe one', async () => {
    completeProviderSignup.mockResolvedValue({ emailVerificationSent: false });
    const user = userEvent.setup();
    mockState = { ...payload, next: '/join/abc' };
    const { unmount } = render(<FinishSignupPage />);
    await fill(user, '1995-01-01');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ href: '/join/abc' }));
    unmount();

    mockNavigate.mockClear();
    mockState = { ...payload, next: '//evil.example' };
    render(<FinishSignupPage />);
    await fill(user, '1995-01-01');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' }));
  });

  it('shows the message and a link back to /login on SIGNUP_EXPIRED', async () => {
    completeProviderSignup.mockRejectedValue(new ApiClientError('Sign-up took too long. Start again.', 400, 'SIGNUP_EXPIRED'));
    const user = userEvent.setup();
    render(<FinishSignupPage />);
    await fill(user, '1995-01-01');
    expect(await screen.findByText(/Sign-up took too long/)).toBeInTheDocument();
        const link = screen.getByRole('link', { name: 'Back to sign in' });
    expect(link).toHaveAttribute('href', '/login');
    // The recovery link is its own 44px target, outside the alert text.
    expect(screen.getByRole('alert')).not.toContainElement(link);
    expect(link).toHaveClass('min-h-11');
  });

  it('moves the focus to that link however early the browser draws a frame', async () => {
    // WebKit can run a frame callback before React has drawn the link.
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 0;
    });
    completeProviderSignup.mockRejectedValue(new ApiClientError('Sign-up took too long. Start again.', 400, 'SIGNUP_EXPIRED'));
    render(<FinishSignupPage />);
    await fill(userEvent.setup(), '1995-01-01');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveFocus());
    raf.mockRestore();
  });
});
