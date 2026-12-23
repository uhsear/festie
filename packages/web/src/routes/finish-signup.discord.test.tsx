import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockState: unknown;
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: mockState }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));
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
const setEnabled = vi.fn();
vi.mock('../hooks/useDiscordSharing', () => ({ useDiscordSharing: () => ({ setEnabled, saving: false, query: {} }) }));

import FinishSignupPage from './finish-signup';

const payload = { status: 'needs-signup', signupToken: 'tok', suggestedUsername: 'dee', email: 'dee@example.com', name: 'Dee' };

async function submit() {
  fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-01-01' } });
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('finish sign-up after Discord', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    completeProviderSignup.mockResolvedValue({ emailVerificationSent: false });
  });

  it('asks about sharing picks before leaving, then goes on to next', async () => {
    mockState = { ...payload, provider: 'discord', next: '/crew' };
    render(<FinishSignupPage />);
    expect(screen.getByLabelText('Username')).toHaveValue('dee');
    await submit();
    expect(await screen.findByText('Let people in party favors compare your picks?')).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
    // The account exists, so the festival loads behind the consent question.
    expect(mockHandoff.startSignedInHandoff).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ href: '/crew' }));
  });

  it('tells the user the shown email address is used for account email, and says nothing when no address is shown', () => {
    mockState = { ...payload, provider: 'discord' };
    const { unmount } = render(<FinishSignupPage />);
    expect(screen.getByText('Festie will email this address about your account. You can change it later in More.')).toBeInTheDocument();
    unmount();
    mockState = { ...payload, email: null, provider: 'apple' };
    render(<FinishSignupPage />);
    expect(screen.queryByText(/Festie will email this address/)).not.toBeInTheDocument();
  });

  it('explains a missing Discord email instead of saying Hidden by Apple', () => {
    mockState = { ...payload, email: null, provider: 'discord' };
    render(<FinishSignupPage />);
    // The sentence sits under the field, where it wraps; inside the single-line value it was cut off.
    expect(screen.getByLabelText('Email')).toHaveValue('');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('No verified email on your Discord account. Add one in More.');
    expect(screen.getByText('No verified email on your Discord account. Add one in More.')).toBeVisible();
  });

  it('keeps Hidden by Apple for an Apple sign-up with no email', () => {
    mockState = { ...payload, email: null, provider: 'apple' };
    render(<FinishSignupPage />);
    expect(screen.getByLabelText('Email')).toHaveValue('Hidden by Apple');
  });

  it('does not ask after a Google or Apple sign-up', async () => {
    mockState = payload;
    render(<FinishSignupPage />);
    await submit();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' }));
    expect(screen.queryByText('Let people in party favors compare your picks?')).not.toBeInTheDocument();
  });
});
