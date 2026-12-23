import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockUpdate = vi.fn();
let storeUser: Record<string, unknown>;

vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ user: storeUser, updatePaymentHandles: (...a: unknown[]) => mockUpdate(...a) }),
}));
vi.mock('@festie/shared/services/api', () => ({
  mapErrorToUserMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import PaymentHandlesSection from './PaymentHandlesSection';

describe('PaymentHandlesSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeUser = { id: 'u1', username: 'raver' };
    mockUpdate.mockResolvedValue({ venmoHandle: 'sam', cashappCashtag: null, paypalHandle: null });
  });

  it('shows the three prefixes', () => {
    render(<PaymentHandlesSection />);
    expect(screen.getByText('@')).toBeInTheDocument();
    expect(screen.getByText('$')).toBeInTheDocument();
    expect(screen.getByText('paypal.me/')).toBeInTheDocument();
  });

  it('shows a Test link only for a filled field', async () => {
    render(<PaymentHandlesSection />);
    expect(screen.queryByRole('link')).toBeNull();
    await userEvent.type(screen.getByLabelText('Venmo username'), 'sam');
    const link = screen.getByRole('link', { name: /Venmo username/ });
    expect(link).toHaveAttribute('href', 'https://venmo.com/sam');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('saves trimmed values through the store', async () => {
    render(<PaymentHandlesSection />);
    await userEvent.type(screen.getByLabelText('Venmo username'), '  sam ');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mockUpdate).toHaveBeenCalledWith({ venmoHandle: 'sam', cashappCashtag: '', paypalHandle: '' });
  });

  it('follows a refreshed user without turning Save on', () => {
    storeUser = { id: 'u1', venmoHandle: 'old' };
    const { rerender } = render(<PaymentHandlesSection />);
    storeUser = { id: 'u1', venmoHandle: 'new' };
    rerender(<PaymentHandlesSection />);
    expect(screen.getByLabelText('Venmo username')).toHaveValue('new');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows the normalized stored value after a successful save', async () => {
    const { rerender } = render(<PaymentHandlesSection />);
    await userEvent.type(screen.getByLabelText('Venmo username'), '@sam');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    storeUser = { id: 'u1', venmoHandle: 'sam' };
    rerender(<PaymentHandlesSection />);
    expect(screen.getByLabelText('Venmo username')).toHaveValue('sam');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('saves the refreshed handle, not the old one, when another field is edited', async () => {
    storeUser = { id: 'u1', venmoHandle: 'old' };
    const { rerender } = render(<PaymentHandlesSection />);
    storeUser = { id: 'u1', venmoHandle: 'new' };
    rerender(<PaymentHandlesSection />);
    await userEvent.type(screen.getByLabelText('Cash App $cashtag'), 'cash');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mockUpdate).toHaveBeenCalledWith({ venmoHandle: 'new', cashappCashtag: 'cash', paypalHandle: '' });
  });

  it('keeps a cleared field as an edit', async () => {
    storeUser = { id: 'u1', venmoHandle: 'old' };
    render(<PaymentHandlesSection />);
    await userEvent.clear(screen.getByLabelText('Venmo username'));
    expect(screen.getByLabelText('Venmo username')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows a failed save inline', async () => {
    mockUpdate.mockRejectedValue(new Error('rejected'));
    render(<PaymentHandlesSection />);
    await userEvent.type(screen.getByLabelText('Venmo username'), 'bad handle!!');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
