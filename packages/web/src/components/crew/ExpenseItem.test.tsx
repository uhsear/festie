import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExpenseItem, { type ExpenseItemProps } from './ExpenseItem';

const foodCategory = { id: 'food', icon: 'utensils' as const, label: 'Food' };
const transportCategory = { id: 'transport', icon: 'car' as const, label: 'Transport' };

function makeProps(overrides: Partial<ExpenseItemProps> = {}): ExpenseItemProps {
  return {
    id: 'exp-1',
    description: 'Pizza for the crew',
    amount: 45.5,
    paidByName: 'Alice',
    paidByMe: false,
    splitCount: 4,
    canRemove: false,
    category: foodCategory,
    onRemove: vi.fn(),
    isRemoving: false,
    ...overrides,
  };
}

describe('ExpenseItem', () => {
  it('renders the description', () => {
    render(<ExpenseItem {...makeProps()} />);
    expect(screen.getByText('Pizza for the crew')).toBeInTheDocument();
  });

  it('renders a category icon, not an emoji', () => {
    const { container } = render(<ExpenseItem {...makeProps()} />);
    expect(container.querySelector('svg.lucide-utensils')).toBeInTheDocument();
  });

  it('formats numeric amount to two decimal places', () => {
    render(<ExpenseItem {...makeProps({ amount: 45.5 })} />);
    expect(screen.getByText(/\$45\.50/)).toBeInTheDocument();
  });

  it('formats string amount to two decimal places', () => {
    render(<ExpenseItem {...makeProps({ amount: '100' })} />);
    expect(screen.getByText(/\$100\.00/)).toBeInTheDocument();
  });

  it('handles amount with many decimals', () => {
    render(<ExpenseItem {...makeProps({ amount: 33.333 })} />);
    expect(screen.getByText(/\$33\.33/)).toBeInTheDocument();
  });

  it('shows payer name when someone else paid', () => {
    render(<ExpenseItem {...makeProps({ paidByMe: false, paidByName: 'Bob' })} />);
    expect(screen.getByText(/Bob paid/)).toBeInTheDocument();
  });

  it('names "Someone" when a queued row has no payer name', () => {
    render(<ExpenseItem {...makeProps({ paidByMe: false, paidByName: '' })} />);
    expect(screen.getByText(/Someone paid/)).toBeInTheDocument();
  });

  it('renders as a list item', () => {
    render(<ul><ExpenseItem {...makeProps()} /></ul>);
    expect(screen.getByRole('listitem')).toBeInTheDocument();
  });

  it('shows "You" when the current user paid', () => {
    render(<ExpenseItem {...makeProps({ paidByMe: true })} />);
    expect(screen.getByText(/You paid/)).toBeInTheDocument();
  });

  it('displays split count when greater than zero', () => {
    render(<ExpenseItem {...makeProps({ splitCount: 3 })} />);
    expect(screen.getByText(/split 3 ways/)).toBeInTheDocument();
  });

  it('uses the singular for a split of one', () => {
    render(<ExpenseItem {...makeProps({ splitCount: 1 })} />);
    expect(screen.getByText(/split 1 way$/)).toBeInTheDocument();
  });

  it('hides split info when splitCount is zero', () => {
    render(<ExpenseItem {...makeProps({ splitCount: 0 })} />);
    expect(screen.queryByText(/split/)).not.toBeInTheDocument();
  });

  /** Edit and Remove stand in the sheet that a tap on the row opens. */
  const openSheet = () => userEvent.click(screen.getByRole('button', { name: /^Pizza for the crew/ }));

  it('shows remove button when canRemove is true', async () => {
    render(<ExpenseItem {...makeProps({ canRemove: true })} />);
    await openSheet();
    expect(screen.getByRole('button', { name: /^Remove expense/ })).toBeInTheDocument();
  });

  it('hides remove button when canRemove is false, even for the payer', async () => {
    const { rerender } = render(<ExpenseItem {...makeProps({ paidByMe: true, canRemove: false })} />);
    // Nothing to do, so nothing to open.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<ExpenseItem {...makeProps({ paidByMe: true, canRemove: false, canEdit: true })} />);
    await openSheet();
    expect(screen.getByRole('button', { name: /^Edit expense/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove expense/ })).not.toBeInTheDocument();
  });

  it('does not open while the create is in flight, so it offers no Edit', () => {
    render(<ExpenseItem {...makeProps({ canEdit: true, canRemove: true, saving: true })} />);
    expect(screen.getByText('Pizza for the crew')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Edit/)).not.toBeInTheDocument();
  });

  it('calls onRemove with the expense id when remove is clicked', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(<ExpenseItem {...makeProps({ canRemove: true, id: 'exp-42', onRemove })} />);
    await openSheet();
    await user.click(screen.getByRole('button', { name: /^Remove expense/ }));
    expect(onRemove).toHaveBeenCalledWith('exp-42');
  });

  it('disables remove button when isRemoving is true', async () => {
    render(<ExpenseItem {...makeProps({ canRemove: true, isRemoving: true })} />);
    await openSheet();
    expect(screen.getByRole('button', { name: /^Remove expense/ })).toBeDisabled();
  });

  it('says in the sheet what the row leaves out', async () => {
    render(<ExpenseItem {...makeProps({ canEdit: true, shareLine: 'Your share $11.38', trailLine: 'Added by Bob', addedLine: '22h ago' })} />);
    expect(screen.getByText('Alice paid. Your share $11.38')).toBeInTheDocument();
    await openSheet();
    const sheet = screen.getByRole('dialog', { name: 'Pizza for the crew' });
    expect(sheet).toHaveAccessibleDescription('Alice paid, split 4 ways');
    for (const line of ['$45.50', 'Your share $11.38', 'Added by Bob', '22h ago']) expect(sheet).toHaveTextContent(line);
  });

  it('marks an offline-queued expense "Not sent yet"', () => {
    render(<ExpenseItem {...makeProps({ optimistic: true, id: 'POST:/crews/c1/expenses:x' })} />);
    expect(screen.getByText('Not sent yet')).toBeInTheDocument();
  });

  it('shows the edit button only when canEdit is true', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const { rerender } = render(<ExpenseItem {...makeProps({ canEdit: false, onEdit })} />);
    expect(screen.queryByRole('button', { name: /^Edit expense/ })).not.toBeInTheDocument();
    rerender(<ExpenseItem {...makeProps({ canEdit: true, id: 'exp-7', onEdit })} />);
    await openSheet();
    await user.click(screen.getByRole('button', { name: /^Edit expense/ }));
    expect(onEdit).toHaveBeenCalledWith('exp-7');
  });

  it('renders the share, trail and status lines when given', () => {
    render(
      <ExpenseItem
        {...makeProps({
          shareLine: 'Your share $12.40',
          trailLine: 'Added by Alex · Edited by Sam 2h ago',
          statusLine: 'Sam confirmed it arrived.',
        })}
      />,
    );
    expect(screen.getByText('Your share $12.40')).toBeInTheDocument();
    expect(screen.getByText('Added by Alex · Edited by Sam 2h ago')).toBeInTheDocument();
    expect(screen.getByText('Sam confirmed it arrived.')).toBeInTheDocument();
  });

  it('formats the amount in the crew currency', () => {
    render(<ExpenseItem {...makeProps({ amount: 12.4, currency: 'EUR' })} />);
    expect(screen.getByText(/€12\.40/)).toBeInTheDocument();
  });

  it('renders with a different category', () => {
    const { container } = render(<ExpenseItem {...makeProps({ category: transportCategory })} />);
    expect(container.querySelector('svg.lucide-car')).toBeInTheDocument();
  });
});
