// The pages before the app have one frame: one h1 and one filled button each, also where they end a task.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let mockSearch: Record<string, unknown> = {};
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn().mockResolvedValue(undefined),
  useSearch: () => mockSearch,
  useLocation: () => ({ state: { status: 'needs-signup', signupToken: 'tok', suggestedUsername: 'ada_l', email: 'ada@example.com', name: 'Ada' } }),
  Link: ({ to, children, search: _search, ...rest }: { to: string; search?: unknown; children: ReactNode } & ComponentProps<'a'>) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@festie/shared', () => ({
  useAuth: () => ({
    login: vi.fn(),
    register: vi.fn(),
    completeProviderSignup: vi.fn(),
    forgotPassword: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi.fn(),
    isLoading: false,
    error: null,
  }),
}));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../components/auth/ProviderButtons', () => ({ default: () => null }));
vi.mock('../hooks/useFestivalLoader', () => ({ prefetchFestivalList: vi.fn(), startSignedInHandoff: vi.fn(), readSignupRef: () => undefined }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({ RenderErrorBoundary: ({ children }: { children: ReactNode }) => <>{children}</> }));

import { buttonClasses } from '../components/ui/Button';
import LoginPage from './login';
import RegisterPage from './register';
import FinishSignupPage from './finish-signup';
import ForgotPasswordPage from './forgot-password';
import ResetPasswordPage from './reset-password';

const fill = buttonClasses().split(' ').find((name) => /^bg-/.test(name))!;
const quiet = buttonClasses({ variant: 'quiet' }).split(' ').find((name) => /^bg-/.test(name))!;
/** The filled buttons; the switch between sign in and create account is a choice, not a button. */
const filled = () =>
  [...document.querySelectorAll('button, a')].filter((el) => el.classList.contains(fill) && !el.closest('nav')).map((el) => el.textContent);

describe('pages before the app', () => {
  beforeEach(() => {
    mockSearch = {};
    sessionStorage.clear();
  });

  it.each([
    ['sign in', LoginPage, 'Sign in', 'Sign in'],
    ['create account', RegisterPage, 'Create account', 'Create account'],
    ['finish sign-up', FinishSignupPage, 'One last step', 'Create account'],
    ['reset', ForgotPasswordPage, 'Reset your password', 'Send reset link'],
  ])('%s has one h1 and one filled button', (_name, Page, title, button) => {
    render(<Page />);
    const h1 = screen.getAllByRole('heading', { level: 1 });
    expect(h1).toHaveLength(1);
    expect(h1[0]).toHaveTextContent(title);
    expect(filled()).toEqual([button]);
  });

  it('new password has one h1 and one filled button', () => {
    mockSearch = { token: 'a'.repeat(64) };
    render(<ResetPasswordPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Set a new password');
    expect(filled()).toEqual(['Reset password']);
  });

  it('link sent ends on the page form: picture, words and one filled button', async () => {
    const user = userEvent.setup();
    render(<ForgotPasswordPage />);
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    const group = await screen.findByRole('group', { name: /^Check your email\./ });
    expect(group).toHaveFocus();
    // The picture is a chunk of its own, so it arrives after the words.
    await waitFor(() => expect(group.querySelector('.empty-state-illustration svg')).not.toBeNull());
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(filled()).toEqual(['Back to sign in']);
    expect(screen.getByRole('button', { name: 'Use a different email' })).toHaveClass(quiet);
    expect(screen.queryByTestId('auth-lineup-panel')).toBeNull();
  });

  it('a link without a token ends on the same page form', () => {
    render(<ResetPasswordPage />);
    expect(screen.getByRole('group', { name: /^This link doesn't work\./ })).toHaveFocus();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(filled()).toEqual(['Send a new link']);
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveClass(quiet);
  });
});
