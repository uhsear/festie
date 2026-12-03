import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiClientError } from '@festie/shared/services/api';
import ReportSetDialog from './ReportSetDialog';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));

const svc = vi.hoisted(() => ({ reportSet: vi.fn() }));
vi.mock('@festie/shared/services/moderation', () => svc);

const renderDialog = (onOpenChange = vi.fn()) =>
  render(<ReportSetDialog open onOpenChange={onOpenChange} festivalId="f1" setId="s1" setName="Artist" />);

describe('ReportSetDialog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('blocks submit until a reason is chosen', async () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: 'Wrong time' }));
    expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled();
  });

  it('sends the festival, set, reason and details, toasts and closes', async () => {
    svc.reportSet.mockResolvedValue({ id: 'r1' });
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await userEvent.click(screen.getByRole('radio', { name: 'Wrong stage' }));
    await userEvent.type(screen.getByLabelText('Details (optional)'), 'main stage');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(svc.reportSet).toHaveBeenCalledWith({ festivalId: 'f1', setId: 's1', reason: 'wrong_stage', details: 'main stage' });
    expect(toast).toHaveBeenCalledWith('Report sent', 'success');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('caps the details at 500 characters', () => {
    renderDialog();
    expect(screen.getByLabelText('Details (optional)')).toHaveAttribute('maxlength', '500');
  });

  it('shows an error toast and stays open when the send fails', async () => {
    svc.reportSet.mockRejectedValue(new ApiClientError('Too many', 429));
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await userEvent.click(screen.getByRole('radio', { name: 'Cancelled or not playing' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(toastError).toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
