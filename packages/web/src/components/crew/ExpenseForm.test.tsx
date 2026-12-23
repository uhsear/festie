import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CrewExpense } from '@festie/shared/types';
import ExpenseForm from './ExpenseForm';

const members = [
  { userId: 'me', username: 'me', name: 'Me' },
  { userId: 'sam', username: 'sam', name: 'Sam' },
  { userId: 'alex', username: 'alex', name: 'Alex' },
];

function setup(props: Partial<React.ComponentProps<typeof ExpenseForm>> = {}) {
  const onSubmit = vi.fn();
  render(
    <ExpenseForm
      members={members}
      currentUserId="me"
      currency="USD"
      busy={false}
      onSubmit={onSubmit}
      onCancel={vi.fn()}
      {...props}
    />,
  );
  return { onSubmit, user: userEvent.setup() };
}

describe('ExpenseForm by days attending', () => {
  const day = (i: number) => ({ id: `d${i}`, dayIndex: i, date: `2026-07-0${i + 1}`, label: `Day ${i + 1}` });

  beforeEach(() => {
    useFestivalStore.setState({ days: [day(0), day(1), day(2)] } as never);
    useCrewStore.setState({
      crewDays: [
        { userId: 'sam', dayIndex: 0, answer: 'no' },
        { userId: 'sam', dayIndex: 1, answer: 'no' },
        { userId: 'alex', dayIndex: 0, answer: 'no' },
        { userId: 'alex', dayIndex: 1, answer: 'no' },
        { userId: 'alex', dayIndex: 2, answer: 'no' },
      ],
    });
  });
  afterEach(() => {
    useFestivalStore.setState({ days: [] } as never);
    useCrewStore.setState({ crewDays: [] });
  });

  it('fills shares by days, drops a zero-day member and says so', async () => {
    const { user, onSubmit } = setup();
    await user.type(screen.getByLabelText('Description'), 'Gas');
    await user.type(screen.getByLabelText(/^Amount/), '40');
    await user.click(screen.getByRole('button', { name: 'Split unevenly' }));
    expect(screen.getByRole('group', { name: 'Uneven split' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'By days attending' }));
    expect(screen.getByLabelText('Amount for Me')).toHaveValue(30);
    expect(screen.getByLabelText('Amount for Sam')).toHaveValue(10);
    expect(screen.queryByLabelText('Amount for Alex')).not.toBeInTheDocument();
    expect(screen.getByText('Alex not there any day, so not in this split.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        splitWith: ['me', 'sam'],
        shares: [
          { userId: 'me', cents: 3000 },
          { userId: 'sam', cents: 1000 },
        ],
      }),
    );
  });

  it('hides the button when nobody in the split has answered', async () => {
    useCrewStore.setState({ crewDays: [] });
    const { user } = setup();
    await user.type(screen.getByLabelText(/^Amount/), '40');
    await user.click(screen.getByRole('button', { name: 'Split unevenly' }));
    expect(screen.queryByRole('button', { name: 'By days attending' })).not.toBeInTheDocument();
  });
});

describe('ExpenseForm', () => {
  it('blocks an uneven split that does not add up and shows why', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('Description'), 'Gas');
    await user.type(screen.getByLabelText(/^Amount/), '60');
    await user.click(screen.getByRole('button', { name: 'Split unevenly' }));
    const me = screen.getByLabelText('Amount for Me');
    await user.clear(me);
    await user.type(me, '19');
    await user.clear(screen.getByLabelText('Amount for Sam'));
    await user.type(screen.getByLabelText('Amount for Sam'), '20');
    await user.clear(screen.getByLabelText('Amount for Alex'));
    await user.type(screen.getByLabelText('Amount for Alex'), '20');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'These shares add up to $59.00. They need to add up to $60.00.',
    );
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled();
  });

  it('submits paidBy, splitWith and shares in cents', async () => {
    const { user, onSubmit } = setup();
    await user.type(screen.getByLabelText('Description'), 'Gas');
    await user.type(screen.getByLabelText(/^Amount/), '60');
    await user.selectOptions(screen.getByLabelText('Paid by'), 'sam');
    await user.click(screen.getByRole('button', { name: 'Split unevenly' }));
    for (const [label, value] of [
      ['Me', '10'],
      ['Sam', '20'],
      ['Alex', '30'],
    ] as const) {
      await user.clear(screen.getByLabelText(`Amount for ${label}`));
      await user.type(screen.getByLabelText(`Amount for ${label}`), value);
    }
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        paidBy: 'sam',
        splitWith: ['me', 'sam', 'alex'],
        amount: 60,
        shares: [
          { userId: 'me', cents: 1000 },
          { userId: 'sam', cents: 2000 },
          { userId: 'alex', cents: 3000 },
        ],
      }),
    );
  });

  it('starts "Paid by" on You and omits shares for an even split', async () => {
    const { user, onSubmit } = setup();
    expect(screen.getByLabelText('Paid by')).toHaveValue('me');
    await user.type(screen.getByLabelText('Description'), 'Tent');
    await user.type(screen.getByLabelText(/^Amount/), '30');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty('shares');
  });

  it('prefills an edit from split_amounts', () => {
    const initial: CrewExpense = {
      id: 'e1',
      crew_id: 'c1',
      paid_by: 'sam',
      paid_by_name: 'Sam',
      description: 'Gas',
      amount: 60,
      split_with: ['me', 'sam'],
      split_amounts: { me: 4000, sam: 2000 },
      category: 'transport',
      created_at: '2026-07-01T00:00:00.000Z',
    };
    setup({ initial });
    expect(screen.getByText('Edit expense')).toBeInTheDocument();
    expect(screen.getByLabelText('Paid by')).toHaveValue('sam');
    expect(screen.getByLabelText('Amount for Me')).toHaveValue(40);
    expect(screen.getByLabelText('Amount for Sam')).toHaveValue(20);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  describe('when a split member left the crew', () => {
    const initial: CrewExpense = {
      id: 'e2',
      crew_id: 'c1',
      paid_by: 'gone',
      paid_by_name: 'Gone',
      description: 'Ice',
      amount: 30,
      split_with: ['me', 'sam', 'gone'],
      category: 'food',
      created_at: '2026-07-01T00:00:00.000Z',
    };

    it('keeps them in an edit and shows that they left', async () => {
      const { user, onSubmit } = setup({ initial });
      expect(screen.getByLabelText('Paid by')).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Gone (left the crew)' })).toHaveAttribute('aria-pressed', 'true');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ splitWith: ['me', 'sam', 'gone'] }));
      expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty('paidBy');
    });

    it('prefills their uneven share, and lets the user take them out', async () => {
      const { user } = setup({ initial: { ...initial, split_amounts: { me: 1000, sam: 1500, gone: 500 } } });
      expect(screen.getByLabelText('Amount for Gone (left the crew)')).toHaveValue(5);
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: 'Gone (left the crew)' }));
      expect(screen.queryByLabelText('Amount for Gone (left the crew)')).not.toBeInTheDocument();
    });

    it('leaves them out of a new expense, which the server would refuse', async () => {
      const { user, onSubmit } = setup({ draft: initial });
      expect(screen.queryByRole('button', { name: 'Gone (left the crew)' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ splitWith: ['me', 'sam'] }));
    });
  });

  describe('when the payer left the crew', () => {
    const left: CrewExpense = {
      id: 'e4',
      crew_id: 'c1',
      paid_by: 'gone',
      paid_by_name: 'Gone',
      description: 'Ice',
      amount: 30,
      split_with: ['me', 'sam'],
      category: 'food',
      created_at: '2026-07-01T00:00:00.000Z',
    };

    it('names them, and sends a payer only once one is picked, "You" included', async () => {
      const { user, onSubmit } = setup({ initial: left });
      expect(screen.getByLabelText('Paid by')).toHaveDisplayValue('Gone (left the crew)');
      await user.selectOptions(screen.getByLabelText('Paid by'), 'You');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ paidBy: 'me' }));
    });

    it('sends no payer when none is picked, so they stay the payer', async () => {
      const { user, onSubmit } = setup({ initial: left });
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty('paidBy');
    });

    it('names them when the payer is locked', () => {
      setup({ initial: left, canChangePayer: false });
      expect(screen.getByLabelText('Paid by')).toBeDisabled();
      expect(screen.getByLabelText('Paid by')).toHaveDisplayValue('Gone (left the crew)');
    });

    it('still sends a valid payer for a new expense', async () => {
      const { user, onSubmit } = setup({ draft: left });
      expect(screen.getByLabelText('Paid by')).toHaveDisplayValue('You');
      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ paidBy: 'me' }));
    });
  });

  it('locks "Paid by" and leaves the payer out when this user may not change it', async () => {
    const initial: CrewExpense = {
      id: 'e3',
      crew_id: 'c1',
      paid_by: 'sam',
      paid_by_name: 'Sam',
      description: 'Ice',
      amount: 30,
      split_with: ['me', 'sam'],
      category: 'food',
      created_at: '2026-07-01T00:00:00.000Z',
    };
    const { user, onSubmit } = setup({ initial, canChangePayer: false });
    expect(screen.getByLabelText('Paid by')).toBeDisabled();
    expect(
      screen.getByText('Only the payer, the person who added this, or the crew owner can change who paid.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty('paidBy');
  });
});

describe('ExpenseForm amount validation', () => {
  it('explains an amount under one cent and flags the field', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('Description'), 'Gas');
    await user.type(screen.getByLabelText(/^Amount/), '0.001');
    expect(screen.queryByText('Enter an amount of at least $0.01')).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByText('Enter an amount of at least $0.01')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Amount/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled();
  });

  it('explains an amount over the maximum and blocks submit', async () => {
    const { user, onSubmit } = setup();
    await user.type(screen.getByLabelText('Description'), 'Gas');
    await user.type(screen.getByLabelText(/^Amount/), '99999999999');
    await user.tab();
    expect(screen.getByText("Amount can't be more than $99,999,999.99")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('ExpenseForm double submit', () => {
  async function fill(onSubmit: () => Promise<unknown>) {
    const props = { members, currentUserId: 'me', currency: 'USD', busy: false, onSubmit, onCancel: vi.fn() };
    render(<ExpenseForm {...props} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Description'), 'dbl');
    await user.type(screen.getByLabelText(/^Amount/), '3');
    return user;
  }

  it('submits once on a double click while the save is pending, again after it settles', async () => {
    let finish: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const user = await fill(onSubmit);
    await user.dblClick(screen.getByRole('button', { name: 'Add expense' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(async () => {
      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      expect(onSubmit).toHaveBeenCalledTimes(2);
    });
  });

  it('allows a retry after a save that rejects without busy ever rendering', async () => {
    const onSubmit = vi.fn(() => Promise.reject(new Error('offline')));
    const user = await fill(onSubmit);
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(async () => {
      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      expect(onSubmit.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('ExpenseForm split guidance', () => {
  it('says why Add expense is disabled when nobody is in the split', async () => {
    const { user } = setup();
    for (const name of ['Me', 'Sam', 'Alex']) await user.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick at least one person to split with.');
    expect(screen.getByRole('button', { name: 'Add expense' })).toHaveAccessibleDescription(
      'Pick at least one person to split with.',
    );
  });
});
