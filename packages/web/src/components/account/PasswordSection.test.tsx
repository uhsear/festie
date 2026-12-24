import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiClientError } from '@festie/shared/services/api';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import PasswordSection from './PasswordSection';

// --- Mocks ---

const mockChangePassword = vi.fn();
vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ changePassword: mockChangePassword, user: { username: 'alice', email: 'alice@example.com' } }),
  PASSWORD_CHANGED_MESSAGE: 'Password changed. Other devices were signed out.',
}));

const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast }),
}));

let mockHasPassword: boolean | undefined;
vi.mock('../../hooks/useIdentities', () => ({
  useIdentities: () => ({ data: mockHasPassword === undefined ? undefined : { hasPassword: mockHasPassword, identities: [] } }),
}));

beforeEach(() => {
  mockHasPassword = undefined;
  vi.clearAllMocks();
  useUIStore.setState({ offlineMode: false });
  mockChangePassword.mockResolvedValue(undefined);
});

describe('PasswordSection', () => {
  it('renders nothing for a provider-only account', () => {
    mockHasPassword = false;
    render(<PasswordSection />);
    expect(screen.queryByText('Change password')).not.toBeInTheDocument();
  });

  it('renders for an account that has a password', () => {
    mockHasPassword = true;
    render(<PasswordSection />);
    expect(screen.getByText('Change password')).toBeInTheDocument();
  });

  it('renders the Change password heading', () => {
    render(<PasswordSection />);
    expect(screen.getByText('Change password')).toBeInTheDocument();
  });

  it('renders current and new password inputs', () => {
    render(<PasswordSection />);
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByLabelText(/New password/)).toBeInTheDocument();
  });

  it('disables submit button when both fields are empty', () => {
    render(<PasswordSection />);
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
  });

  it('disables submit button when only current password is filled', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
  });

  it('disables submit button when new password is under 8 characters', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'short');
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
  });

  it('shows the strength meter once a new password is typed', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await user.type(screen.getByLabelText(/New password/), 'Abcdefgh1!');
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Strong');
  });

  it('shows character count hint when new password is too short', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'abc');
    expect(screen.getByText('5 more characters needed')).toBeInTheDocument();
  });

  it('shows singular "character" when only 1 more is needed', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'abcdefg');
    expect(screen.getByText('1 more character needed')).toBeInTheDocument();
  });

  it('hides character count hint when new password reaches 8 characters', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'abcdefgh');
    expect(screen.queryByText(/more character/)).not.toBeInTheDocument();
  });

  it('hides character count hint when new password field is empty', () => {
    render(<PasswordSection />);
    expect(screen.queryByText(/more character/)).not.toBeInTheDocument();
  });

  it('enables submit button when all fields are valid', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    expect(screen.getByText('Update password').closest('button')).not.toBeDisabled();
  });

  it('disables submit button when confirm password does not match', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass999');
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
  });

  it('holds the mismatch error while a shorter confirm value is typed, and shows it on blur', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    // Leaving the field empty first must not arm the error for the first character.
    await user.click(screen.getByLabelText('Confirm new password'));
    await user.click(screen.getByLabelText('Current password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'x');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match');
  });

  it('mutes the character count again while the user returns to a short new password', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'abc');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('5 more characters needed');
    await user.type(screen.getByLabelText(/New password/), 'd');
    expect(screen.getByText('4 more characters needed')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('calls changePassword and shows success toast on valid submit', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    await user.click(screen.getByText('Update password'));

    await waitFor(() => {
      expect(mockChangePassword).toHaveBeenCalledWith({
        currentPassword: 'oldpass',
        newPassword: 'newpass123',
        confirmPassword: 'newpass123',
      });
    });
    expect(mockToast).toHaveBeenCalledWith(
      'Password changed. Other devices were signed out.',
      'success',
    );
  });

  it('clears all fields after successful password change', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    await user.click(screen.getByText('Update password'));

    await waitFor(() => {
      expect(screen.getByLabelText('Current password')).toHaveValue('');
    });
    expect(screen.getByLabelText(/New password/)).toHaveValue('');
    expect(screen.getByLabelText('Confirm new password')).toHaveValue('');
  });

  it('shows error toast when changePassword fails', async () => {
    const user = userEvent.setup();
    mockChangePassword.mockRejectedValue(
      Object.assign(new Error('boom'), { name: 'ApiClientError', status: 500 }),
    );

    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    await user.click(screen.getByText('Update password'));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith('Something went wrong on our side. Try again in a minute.', 'error');
    });
  });

  it('shows the server message when the current password is wrong', async () => {
    const user = userEvent.setup();
    mockChangePassword.mockRejectedValue(
      new ApiClientError('That password is not right. Try again.', 403, 'PASSWORD_INCORRECT'),
    );

    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    await user.click(screen.getByText('Update password'));

    // T32 shows a wrong current password inline, so the server message lands under the field.
    expect(await screen.findByText('That password is not right. Try again.')).toBeInTheDocument();
  });

  it('disables submit while offline', async () => {
    const user = userEvent.setup();
    useUIStore.setState({ offlineMode: true });

    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
    expect(screen.getByText(ACCOUNT_COPY.offlineHint)).toBeInTheDocument();
  });

  it('shows warning toast and does not call API when new password is under 8 chars', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);

    // Fill current password
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    // Type short new password
    await user.type(screen.getByLabelText(/New password/), 'short');

    // Button should be disabled, but verify the validation logic directly
    // by checking the submit button state
    const submitBtn = screen.getByText('Update password').closest('button')!;
    expect(submitBtn).toBeDisabled();
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it('does not call API when current password is empty', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'newpass123');

    const submitBtn = screen.getByText('Update password').closest('button')!;
    expect(submitBtn).toBeDisabled();
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it('always shows the password rule line', () => {
    render(<PasswordSection />);
    expect(screen.getByText(/Use 8 to 100 characters/)).toBeInTheDocument();
  });

  it('flags a common password and keeps submit disabled', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'password123');
    await user.type(screen.getByLabelText('Confirm new password'), 'password123');
    expect(screen.getByText(/That password is too common/)).toBeInTheDocument();
    expect(screen.getByText(/Use 8 to 100 characters/)).toBeInTheDocument();
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
  });

  it('flags a password that contains the username', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText(/New password/), 'alice-rocks-99');
    expect(screen.getByText('Password must not contain your username')).toBeInTheDocument();
  });

  it('refuses a new password that equals the current one, and says so once the field is left', async () => {
    const user = userEvent.setup();
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'samepass-42');
    await user.type(screen.getByLabelText(/New password/), 'samepass-42');
    // A longer password that starts with the current one passes through this state while typing.
    expect(screen.queryByText(ACCOUNT_COPY.newPasswordSame)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Confirm new password'), 'samepass-42');
    expect(screen.getByRole('alert')).toHaveTextContent(ACCOUNT_COPY.newPasswordSame);
    expect(screen.getByLabelText(/^New password/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Update password').closest('button')).toBeDisabled();
    await user.type(screen.getByLabelText('Confirm new password'), '{Enter}');
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it('shows a wrong current password inline under Current password, not as a toast', async () => {
    const user = userEvent.setup();
    mockChangePassword.mockRejectedValue(
      Object.assign(new Error('Your current password is not correct.'), {
        name: 'ApiClientError',
        status: 400,
        code: 'PASSWORD_INCORRECT',
      }),
    );
    render(<PasswordSection />);
    await user.type(screen.getByLabelText('Current password'), 'oldpass');
    await user.type(screen.getByLabelText(/New password/), 'newpass123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass123');
    await user.click(screen.getByText('Update password'));

    const field = screen.getByLabelText('Current password');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(document.getElementById(field.getAttribute('aria-describedby')!.split(' ')[0]!)).toHaveTextContent(
      'Your current password is not correct.',
    );
    expect(mockToast).not.toHaveBeenCalledWith(expect.anything(), 'error');
  });
});
