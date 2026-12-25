import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChangeEmailModal from './ChangeEmailModal';

const onSubmit = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  onSubmit.mockResolvedValue(undefined);
});

const renderModal = (currentEmail = 'old@example.com') =>
  render(<ChangeEmailModal currentEmail={currentEmail} onClose={onClose} onSubmit={onSubmit} />);

const fillForm = async (user: ReturnType<typeof userEvent.setup>, email = 'new@example.com') => {
  await user.type(screen.getByLabelText('New email'), email);
  await user.type(screen.getByLabelText('Current password'), 'hunter2hunter2');
};

describe('ChangeEmailModal', () => {
  it('lets the user reveal the current password', async () => {
    const user = userEvent.setup();
    renderModal();
    const field = screen.getByLabelText('Current password');
    expect(field).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
  });

  it('renders as a labelled dialog with both fields', () => {
    renderModal();
    expect(screen.getByRole('dialog', { name: 'Change email' })).toBeInTheDocument();
    expect(screen.getByLabelText('New email')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
  });

  it('explains that the address only changes once the link is used', () => {
    renderModal();
    expect(screen.getByText(/login email\s+stays the same until you open that link/)).toBeInTheDocument();
  });

  it('says "Add Email" when no address is on file', () => {
    render(<ChangeEmailModal onClose={onClose} onSubmit={onSubmit} />);
    expect(screen.getByRole('dialog', { name: 'Add email' })).toBeInTheDocument();
  });

  it('drops the password field for a provider-only account and submits without one', async () => {
    const user = userEvent.setup();
    render(<ChangeEmailModal currentEmail="old@example.com" needsPassword={false} onClose={onClose} onSubmit={onSubmit} />);
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('New email'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'Send verification link' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('new@example.com', undefined));
  });

  it('disables submit until both fields are filled', async () => {
    const user = userEvent.setup();
    renderModal();
    const submit = screen.getByRole('button', { name: 'Send verification link' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('New email'), 'new@example.com');
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('Current password'), 'hunter2hunter2');
    expect(submit).toBeEnabled();
  });

  it('submits the trimmed address with the current password', async () => {
    const user = userEvent.setup();
    renderModal();
    await fillForm(user, '  new@example.com  ');
    await user.click(screen.getByRole('button', { name: 'Send verification link' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('new@example.com', 'hunter2hunter2'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('refuses the address already on the account, in any letter case', async () => {
    const user = userEvent.setup();
    renderModal('Old@example.com');
    await fillForm(user, ' OLD@Example.com ');
    await user.click(screen.getByRole('button', { name: /send verification link/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('That is already your email.');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sends the current address while a change is pending, because that cancels the change', async () => {
    const user = userEvent.setup();
    render(<ChangeEmailModal currentEmail="old@example.com" pendingEmail="typo@example.com" onClose={onClose} onSubmit={onSubmit} />);
    await fillForm(user, 'old@example.com');
    await user.click(screen.getByRole('button', { name: /send verification link/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('old@example.com', 'hunter2hunter2'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the server message inline when the password is wrong', async () => {
    const user = userEvent.setup();
    onSubmit.mockRejectedValue(
      Object.assign(new Error('Incorrect password'), { name: 'ApiClientError', status: 400, retryAfter: null }),
    );
    renderModal();
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Send verification link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect password');
  });

  it('shows a wait-and-retry message when the route rate limits', async () => {
    const user = userEvent.setup();
    onSubmit.mockRejectedValue(
      Object.assign(new Error('Too many requests'), { name: 'ApiClientError', status: 429, retryAfter: '30' }),
    );
    renderModal();
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Send verification link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries. Wait 30 seconds and try again.');
    // Still open and retryable — the modal never closes itself on failure.
    expect(screen.getByRole('button', { name: 'Send verification link' })).toBeEnabled();
  });

  it('closes on Cancel', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });
});
