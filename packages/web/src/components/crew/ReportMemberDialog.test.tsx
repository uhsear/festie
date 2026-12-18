import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiClientError } from '@festie/shared/services/api';
import ReportMemberDialog from './ReportMemberDialog';
import '@/test-a11y';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));

const svc = vi.hoisted(() => ({ reportUser: vi.fn() }));
vi.mock('@festie/shared/services/moderation', () => svc);

const renderDialog = (onOpenChange = vi.fn()) =>
  render(<ReportMemberDialog open onOpenChange={onOpenChange} crewId="c1" userId="u2" displayName="Bob" />);

describe('ReportMemberDialog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('blocks submit until a reason is chosen and shows the support address', async () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Or email support@festie.us' })).toHaveAttribute('href', 'mailto:support@festie.us');
    await userEvent.click(screen.getByRole('radio', { name: 'Spam' }));
    expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled();
  });

  it('sends the report, shows a toast and closes', async () => {
    svc.reportUser.mockResolvedValue({ id: 'r1' });
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await userEvent.click(screen.getByRole('radio', { name: 'Harassment or bullying' }));
    await userEvent.type(screen.getByLabelText('Details (optional)'), 'rude');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(svc.reportUser).toHaveBeenCalledWith({ reportedUserId: 'u2', crewId: 'c1', reason: 'harassment', details: 'rude' });
    expect(toast).toHaveBeenCalledWith('Report sent', 'success');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('caps the details at 500 characters', () => {
    renderDialog();
    expect(screen.getByLabelText('Details (optional)')).toHaveAttribute('maxlength', '500');
  });

  it('shows an error toast and stays open on a 403', async () => {
    svc.reportUser.mockRejectedValue(new ApiClientError('Forbidden', 403));
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await userEvent.click(screen.getByRole('radio', { name: 'Spam' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(toastError).toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('has no structural a11y violations', async () => {
    renderDialog();
    await expect(document.body).toBeAccessible();
  });
});
