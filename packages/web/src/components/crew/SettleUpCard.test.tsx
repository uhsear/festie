import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CrewSettlement } from '@festie/shared/types';
import SettleUpCard from './SettleUpCard';

const owe: CrewSettlement = { fromUserId: 'me', fromName: 'Me', toUserId: 'u2', toName: 'Kai', amountCents: 500, amount: 5, payeeHandles: { venmo: null, cashapp: null, paypal: null } };
const owed: CrewSettlement = { fromUserId: 'u3', fromName: 'Mira', toUserId: 'me', toName: 'Me', amountCents: 300, amount: 3, payeeHandles: { venmo: null, cashapp: null, paypal: null } };

const setup = (over: Partial<Parameters<typeof SettleUpCard>[0]> = {}) => {
  const props = {
    myPayments: [owe],
    myReceipts: [owed],
    nonZeroBalances: [],
    settleView: 'fewest' as const,
    onSettleViewChange: vi.fn(),
    currentUserId: 'me',
    currency: 'USD',
    settlePending: false,
    remindPending: false,
    onPay: vi.fn(),
    onRemind: vi.fn(),
    ...over,
  };
  render(<SettleUpCard {...props} />);
  return props;
};

describe('SettleUpCard', () => {
  it('records a payment and sends a reminder', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: /I've paid Kai/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Remind Mira' }));
    expect(props.onPay).toHaveBeenCalledWith(owe);
    expect(props.onRemind).toHaveBeenCalledWith('u3', 'Mira');
  });

  it('turns off only the recipient whose payment is not sent yet, and says why', () => {
    const waiting = {
      id: 'w1',
      crew_id: 'c1',
      paid_by: 'me',
      paid_by_name: 'Me',
      description: 'Settlement payment',
      amount: 5,
      split_with: ['u2'],
      category: 'settlement',
      created_at: '2026-07-01T00:00:00Z',
      _optimistic: true,
    };
    setup({ myPayments: [owe, { ...owe, toUserId: 'u4', toName: 'Lee' }], waitingPayments: [waiting] });
    expect(screen.getByRole('button', { name: /I've paid Kai/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /I've paid Lee/ })).toBeEnabled();
    expect(screen.getByText("Your payment to Kai isn't sent yet. You can record another once it is.")).toBeInTheDocument();
    expect(screen.queryByText(/payment to Lee isn't sent yet/)).toBeNull();
  });

  it('disables Remind and says Reminded today once that person was reminded', () => {
    setup({ remindedUserIds: new Set(['u3']) });
    expect(screen.getByRole('button', { name: 'Reminded today' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Remind Mira' })).toBeNull();
  });

  it('stacks the heading above a full-width two-column switch, so no label wraps mid-word', () => {
    setup();
    const heading = screen.getByText('Settle up');
    const tablist = screen.getByRole('tablist', { name: 'Settle-up view' });
    expect(heading.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.parentElement).toBe(tablist.parentElement);
    expect(tablist).toHaveClass('grid', 'grid-cols-2');
    // At large text a half-width tab cannot hold "payments", so the tabs stack.
    expect(tablist).toHaveClass('@max-[12rem]:grid-cols-1');
    expect(tablist.parentElement).toHaveClass('@container');
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveClass('text-sm', 'break-normal');
    }
  });

  it('says so when nothing is owed', () => {
    setup({ myPayments: [], myReceipts: [] });
    expect(screen.getByText("You're all settled up.")).toBeInTheDocument();
  });

  it('shows a zero message in the everyone view', () => {
    setup({ settleView: 'everyone' });
    expect(screen.getByText("Everyone's balance is zero.")).toBeInTheDocument();
  });
});
