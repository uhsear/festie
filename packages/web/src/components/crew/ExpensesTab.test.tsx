import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, useAuthStore } from '@festie/shared';
import { dismissFailed, setWaiting } from '@festie/shared/services';
import { useCrewStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { rememberKey } from '@festie/shared/utils/inFlightRows';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import { guardCrewRows, showWaitingRows } from '../../lib/queryPersist';
import ExpensesTab from './ExpensesTab';

// Other tests replace the store action; the offline ones need the real one.
const realSettle = useCrewStore.getState().settleExpense;

vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn(), toastUndo: vi.fn() }),
}));

const members = [
  { userId: 'me', username: 'me', name: 'Me' },
  { userId: 'sam', username: 'sam', name: 'Sam' },
];

const expense = (over: Record<string, unknown>) => ({
  id: 'e1',
  crew_id: 'crew-1',
  paid_by: 'sam',
  created_by: 'sam',
  paid_by_name: 'Sam',
  description: 'Groceries',
  amount: 40,
  split_with: ['me', 'sam'],
  split_amounts: null,
  category: 'food',
  planned: false,
  created_at: '2026-07-01T00:00:00Z',
  ...over,
});

const plan = {
  currency: 'USD',
  balances: [
    { userId: 'me', username: 'me', balance: -20 },
    { userId: 'sam', username: 'sam', balance: 20 },
  ],
  settlements: [
    {
      fromUserId: 'me',
      fromName: 'Me',
      toUserId: 'sam',
      toName: 'Sam',
      amountCents: 2000,
      amount: 20,
      payeeHandles: {},
    },
  ],
};

function mockApi(expenses: unknown[], settlementPlan: unknown = plan) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path.endsWith('/settlement-plan') ? settlementPlan : expenses) as never);
}

function setup(readOnly = false) {
  return renderWithQueryClient(
    <ExpensesTab crewId="crew-1" members={members} currentUserId="me" readOnly={readOnly} />,
  );
}

describe('ExpensesTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useCrewStore.setState({ activeCrew: { id: 'crew-1', name: 'Night Owls', owner: 'sam' }, remindedOn: {} } as never);
  });

  it('shows the currency label and no filter tabs with no expenses', async () => {
    mockApi([], { currency: 'USD', balances: [], settlements: [] });
    setup();
    expect(await screen.findByText('Amounts in USD')).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Filter expenses' })).not.toBeInTheDocument();
  });

  it('leads with the answer and its Add expense button, and prints the currency as a plain row after the list', async () => {
    mockApi([], { currency: 'USD', balances: [], settlements: [] });
    const { container } = setup();
    const caption = await screen.findByText('Amounts in USD');
    expect(caption.className).not.toMatch(/\b(border|bg-bg-card|rounded)/);
    // Every crew counts in US dollars, so there is nothing to pick.
    expect(caption.closest('[data-row]')!.querySelector('button')).toBeNull();
    const add = screen.getByRole('button', { name: 'Add expense' });
    const lead = screen.getByRole('heading', { name: 'All settled up' }).closest('section')!;
    expect(lead).toContainElement(add);
    // StaleNote keeps an always-mounted live region first in the tab; the lead is first of everything visible.
    const visible = [...container.querySelector('.page-panes')!.children[0]!.children].filter((el) => el.getAttribute('role') !== 'status');
    expect(visible[0]).toBe(lead);
    expect(document.getElementById('expenses-list-panel')!.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lets the owner of a crew in an old currency move it to US dollars', async () => {
    useCrewStore.setState({ activeCrew: { id: 'crew-1', name: 'Night Owls', owner: 'me' } } as never);
    const setExpenseCurrency = vi.fn().mockResolvedValue('sent');
    useCrewStore.setState({ setExpenseCurrency } as never);
    mockApi([], { currency: 'EUR', balances: [], settlements: [] });
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Change currency, EUR now' }));
    expect(screen.getByRole('dialog', { name: 'Currency' })).toHaveAccessibleDescription('A label only. Amounts do not change.');
    await userEvent.click(screen.getByRole('button', { name: /^US Dollar/ }));
    expect(setExpenseCurrency).toHaveBeenCalledWith('crew-1', 'USD');
  });

  it('shows the old currency to a member who is not the owner, without a way to change it', async () => {
    mockApi([], { currency: 'EUR', balances: [], settlements: [] });
    setup();
    expect(await screen.findByText('Amounts in EUR')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Change currency/ })).not.toBeInTheDocument();
  });

  it('says why the money of a person who left still counts, also when nobody owes anything', async () => {
    const left = [{ userId: 'ben', username: 'Ben', balance: -1 }];
    mockApi([expense({})], { currency: 'EUR', balances: [], settlements: [], left });
    setup();
    expect(
      await screen.findByText('Ben left and still owed €1.00. The people who shared those costs now share it.'),
    ).toBeInTheDocument();
  });

  it('hides add, edit and remove on an archived festival and says why', async () => {
    mockApi([expense({})]);
    setup(true);
    expect(await screen.findByText('This festival has ended. This list is read-only.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add expense' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit expense/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove expense/ })).not.toBeInTheDocument();
  });

  it('invites no first expense on an ended crew with an empty list', async () => {
    mockApi([], { currency: 'USD', balances: [], settlements: [] });
    setup(true);
    expect(await screen.findByText('No expenses were added.')).toBeInTheDocument();
    expect(screen.queryByText(/Add the first one/)).not.toBeInTheDocument();
  });

  it.each([false, true])('says what Money does over an empty list, unless the festival ended: %s', async (ended) => {
    mockApi([], { currency: 'USD', balances: [], settlements: [] });
    setup(ended);
    await screen.findByText(ended ? 'No expenses were added.' : 'No expenses yet');
    expect(screen.queryAllByText('Add a shared cost and Festie works out who owes what.')).toHaveLength(ended ? 0 : 1);
  });

  it('splits the Spent, Planned and All filter into three equal columns', async () => {
    mockApi([expense({})]);
    setup();
    expect(await screen.findByRole('tablist', { name: 'Filter expenses' })).toHaveClass('grid', 'grid-cols-3');
  });

  it('puts the filter directly above the list it filters, in the second of two panes', async () => {
    mockApi([expense({})]);
    const { container } = setup();
    const filter = await screen.findByRole('tablist', { name: 'Filter expenses' });
    expect(filter.nextElementSibling).toBe(document.getElementById('expenses-list-panel'));
    const panes = container.querySelector('.page-panes')!.children;
    expect(panes).toHaveLength(2);
    // I owe money, so paying leads the first pane and adding stands with the expenses.
    expect(panes[0]).toContainElement(screen.getByRole('button', { name: "I've paid Sam" }));
    expect(panes[1]).toContainElement(screen.getByRole('button', { name: 'Add expense' }));
    expect(panes[1]).toContainElement(filter);
  });

  describe('the lead', () => {
    const owe = (toUserId: string, toName: string, amountCents: number, payeeHandles: Record<string, string> = {}) => ({
      ...plan.settlements[0],
      toUserId,
      toName,
      amountCents,
      amount: amountCents / 100,
      payeeHandles,
    });
    const owing = (...settlements: ReturnType<typeof owe>[]) => ({
      ...plan,
      balances: [
        { userId: 'me', username: 'me', balance: -settlements.reduce((sum, s) => sum + s.amount, 0) },
        ...settlements.map((s) => ({ userId: s.toUserId, username: s.toName, balance: s.amount })),
      ],
      settlements,
    });
    const leadOf = async (title: string) => within((await screen.findByRole('heading', { level: 2, name: title })).closest('section')!);

    beforeEach(() => {
      useCrewStore.setState({ unsentPayments: [] } as never);
      useUIStore.setState({ pendingSync: 0, failedSync: [] });
    });

    it('pays one person with their first pay link, and gives the others and "I\'ve paid" a quieter button', async () => {
      mockApi([expense({})], owing(owe('sam', 'Sam', 2000, { venmo: 'sam-pays', cashapp: 'sampays' })));
      setup();
      const lead = await leadOf('You owe Sam');
      const [first, second] = lead.getAllByRole('link');
      expect(first).toHaveAccessibleName('Pay with Venmo: Sam (opens in a new tab)');
      expect(first).toHaveAttribute('href', expect.stringMatching(/^https:\/\/(\w+\.)?venmo\.com\/.*20\.00/));
      expect(first).toHaveClass('bg-accent-aqua');
      expect(second).toHaveAccessibleName('Pay with Cash App: Sam (opens in a new tab)');
      for (const quieter of [second, lead.getByRole('button', { name: "I've paid Sam" })]) expect(quieter).not.toHaveClass('bg-accent-aqua');
      // The row of that person has no second set of buttons.
      await userEvent.click(screen.getByRole('tab', { name: 'Fewest payments' }));
      expect(screen.getAllByRole('link')).toHaveLength(2);
      expect(screen.getAllByRole('button', { name: /I've paid/ })).toHaveLength(1);
    });

    it('makes "I\'ve paid" the filled button when that person has no pay name', async () => {
      mockApi([expense({})]);
      setup();
      const lead = await leadOf('You owe Sam');
      expect(lead.getByRole('button', { name: "I've paid Sam" })).toHaveClass('bg-accent-aqua');
      expect(lead.getByText('They have not added a payment name. Pay them directly, then tell Festie.')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('shows the sum without a button when I owe several people, and each row has its own', async () => {
      mockApi([expense({})], owing(owe('sam', 'Sam', 2000, { venmo: 'sam-pays' }), owe('kai', 'Kai', 1250)));
      setup();
      const lead = await leadOf('You owe');
      expect(lead.getByText('$32.50')).toBeInTheDocument();
      expect(lead.queryAllByRole('button')).toEqual([]);
      expect(lead.queryAllByRole('link')).toEqual([]);
      const rows = screen.getAllByText(/^You owe (Sam|Kai) \$/).map((el) => within(el.closest('li')!));
      expect(rows).toHaveLength(2);
      expect(rows[0]!.getByRole('link', { name: /^Pay with Venmo/ })).toBeInTheDocument();
      expect(rows[0]!.getByRole('button', { name: "I've paid Sam" })).toBeEnabled();
      expect(rows[1]!.getByRole('button', { name: "I've paid Kai" })).toBeEnabled();
      expect(document.querySelectorAll('.bg-accent-aqua.min-h-11')).toHaveLength(0);
    });

    it('has no button while my payment waits, and says whether it left this device', async () => {
      const payment = expense({ id: 'pay-1', paid_by: 'me', amount: 20, split_with: ['sam'], category: 'settlement' });
      mockApi([payment], { ...plan, balances: [{ userId: 'sam', username: 'Sam', balance: 0 }], settlements: [] });
      const { unmount } = setup();
      let lead = await leadOf('You owe Sam');
      expect(lead.getByText('$20.00')).toBeInTheDocument();
      expect(lead.getByText('You said you paid. They still have to confirm it.')).toBeInTheDocument();
      expect(lead.queryAllByRole('button')).toEqual([]);
      unmount();

      useCrewStore.setState({ unsentPayments: [{ ...payment, id: 'q1', created_at: '2999-01-01T00:00:00Z', _optimistic: true }] } as never);
      useUIStore.setState({ pendingSync: 1 });
      mockApi([expense({})]);
      setup();
      lead = await leadOf('You owe sam');
      expect(lead.getByText('Goes out when you have a signal')).toBeInTheDocument();
      expect(lead.queryByText(/You said you paid/)).not.toBeInTheDocument();
      expect(lead.queryAllByRole('button')).toEqual([]);
    });

    it('counts a waiting payment once when the list holds the sent one already', async () => {
      const payment = expense({ id: 'pay-2', paid_by: 'me', amount: 20, split_with: ['sam'], category: 'settlement' });
      rememberKey('pay-2', 'q2');
      useCrewStore.setState({ unsentPayments: [{ ...payment, id: 'q2', created_at: '2999-01-01T00:00:00Z', _optimistic: true }] } as never);
      useUIStore.setState({ pendingSync: 1 });
      mockApi([payment], { ...plan, balances: [{ userId: 'sam', username: 'Sam', balance: 0 }], settlements: [] });
      setup();
      const lead = await leadOf('You owe Sam');
      expect(lead.getByText('$20.00')).toBeInTheDocument();
      expect(useCrewStore.getState().unsentPayments).toHaveLength(1);
    });

    it('draws no amount in a colour that says good or bad', async () => {
      mockApi(
        [expense({}), expense({ id: 'p1', paid_by: 'sam', amount: 5, split_with: ['me'], category: 'settlement' })],
        owing(owe('sam', 'Sam', 2000), owe('kai', 'Kai', 1250)),
      );
      setup();
      await leadOf('You owe');
      const amounts = () => [...document.querySelectorAll<HTMLElement>('main *, body *')].filter((el) => /^\$[\d.,]+$/.test(el.textContent ?? ''));
      for (const tab of ['Fewest payments', "Everyone's balance"]) {
        await userEvent.click(screen.getByRole('tab', { name: tab }));
        expect(amounts().length).toBeGreaterThan(4);
        for (const el of amounts()) expect(el.className).not.toMatch(/aqua|coral|danger|red|green/);
      }
    });

    it('shows no button at all in a finished festival', async () => {
      mockApi(
        [expense({}), expense({ id: 'p1', paid_by: 'sam', amount: 5, split_with: ['me'], category: 'settlement' })],
        owing(owe('sam', 'Sam', 2000, { venmo: 'sam-pays' })),
      );
      setup(true);
      await leadOf('You owe Sam');
      for (const tab of ['Fewest payments', "Everyone's balance"]) {
        await userEvent.click(screen.getByRole('tab', { name: tab }));
        expect(screen.queryAllByRole('button')).toEqual([]);
        expect(screen.queryAllByRole('link')).toEqual([]);
      }
      // The row has no sheet to open, so it says all of it.
      expect(screen.getByText('Sam paid, split 2 ways')).toBeInTheDocument();
    });

    it('asks me to confirm a payment that somebody says they sent', async () => {
      const confirmPayment = vi.fn().mockResolvedValue('sent');
      useCrewStore.setState({ confirmPayment } as never);
      mockApi([expense({ id: 'p1', paid_by: 'sam', amount: 5, split_with: ['me'], category: 'settlement' })]);
      setup();
      expect(await screen.findByText('Sam says they paid you $5.00')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /^I got paid/ }));
      expect(confirmPayment).toHaveBeenCalledWith('crew-1', 'p1', true);
    });
  });

  it('shows an error state with Retry when the load fails and nothing is cached', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new Error('boom'));
    setup();
    expect(await screen.findByText("Couldn't load expenses")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('does not guess a currency when the settlement plan fails to load', async () => {
    vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
      if (path.endsWith('/settlement-plan')) throw new Error('boom');
      return [expense({})];
    }) as never);
    setup();
    expect(await screen.findByText("Couldn't load the crew currency")).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says the device is offline when the load fails on a network error', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(Object.assign(new Error('Failed to fetch'), { name: 'ApiClientError', status: 0, isNetworkError: true }));
    setup();
    expect(await screen.findByText("You're offline. Check your connection and try again.")).toBeInTheDocument();
  });

  it('shows total spent and who I owe', async () => {
    mockApi([expense({})]);
    setup();
    expect(await screen.findByText('Night Owls has spent $40.00 so far.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'You owe Sam' }).closest('section')).toHaveTextContent('$20.00');
    expect(screen.getByRole('button', { name: /paid Sam/ })).toBeInTheDocument();
  });

  it('records a payment only after confirming the dialog', async () => {
    mockApi([expense({})]);
    const settleExpense = vi.fn().mockResolvedValue('sent');
    useCrewStore.setState({ settleExpense } as never);
    setup();
    await userEvent.click(await screen.findByRole('button', { name: /paid Sam/ }));
    expect(await screen.findByRole('dialog', { name: 'Record payment' })).toBeInTheDocument();
    expect(settleExpense).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, I paid' }));
    await waitFor(() => expect(settleExpense).toHaveBeenCalledWith('crew-1', { toUserId: 'sam', amount: 20 }));
  });

  describe('a payment saved offline', () => {
    const paidPlan = { currency: 'USD', balances: [], settlements: [] };
    const sentRow = expense({ id: 'pay-1', paid_by: 'me', amount: 20, split_with: ['sam'], category: 'settlement' });
    const paidButton = () => screen.getByRole('button', { name: /I've paid Sam/ });
    const storeRows = () => useCrewStore.getState().unsentPayments;

    let taps = 0;
    /** Settles with Sam while offline: api.post queues the write and hands back the unsent row. */
    async function settleOffline() {
      vi.spyOn(api, 'post').mockImplementation((async (path: string, body: object, options?: { onOptimisticCreate?: (row: object) => void }) => {
        useUIStore.setState({ pendingSync: 1 });
        const queued = { ...body, id: `POST:${path}:${taps++}`, _optimistic: true };
        options?.onOptimisticCreate?.(queued);
        return queued;
      }) as never);
      const client = createTestQueryClient();
      renderWithQueryClient(<ExpensesTab crewId="crew-1" members={members} currentUserId="me" />, client);
      await userEvent.click(await screen.findByRole('button', { name: /I've paid Sam/ }));
      await userEvent.click(await screen.findByRole('button', { name: 'Yes, I paid' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      return client;
    }
    const refetch = (client: ReturnType<typeof createTestQueryClient>) => act(() => client.invalidateQueries());

    beforeEach(() => {
      useCrewStore.setState({ unsentPayments: [], settleExpense: realSettle } as never);
      useUIStore.setState({ pendingSync: 0, failedSync: [] });
      useAuthStore.setState({ user: { id: 'me', username: 'me', name: 'Me', createdAt: '', updatedAt: '' } });
      mockApi([expense({})]);
    });

    it('shows an unsent payment, leaves Total spent alone and blocks a second one', async () => {
      await settleOffline();
      expect(screen.getByText('You paid Sam $20.00')).toBeInTheDocument();
      expect(screen.getByText('Not sent yet')).toBeInTheDocument();
      expect(screen.getByText('Night Owls has spent $40.00 so far.')).toBeInTheDocument();
      expect(paidButton()).toBeDisabled();
      expect(screen.getByText(/Your payment to Sam isn't sent yet/)).toBeInTheDocument();
    });

    it('stays blocked when a reload lands before the payment is sent, also just after the queue empties', async () => {
      const client = await settleOffline();
      await refetch(client);
      expect(paidButton()).toBeDisabled();
      act(() => useUIStore.setState({ pendingSync: 0 }));
      expect(paidButton()).toBeDisabled();
      expect(storeRows()).toHaveLength(1);
    });

    it('stays blocked after another crew was open', async () => {
      const client = await settleOffline();
      await act(() => useCrewStore.getState().selectCrew('crew-2'));
      await act(() => useCrewStore.getState().selectCrew('crew-1'));
      await refetch(client);
      expect(screen.getByText('Not sent yet')).toBeInTheDocument();
      expect(paidButton()).toBeDisabled();
    });

    it('gives way to the sent payment once the list and plan are read again', async () => {
      const client = await settleOffline();
      act(() => useUIStore.setState({ pendingSync: 0 }));
      mockApi([sentRow, expense({})], paidPlan);
      await refetch(client);
      await waitFor(() => expect(screen.queryByText('Not sent yet')).not.toBeInTheDocument());
      expect(screen.getAllByText('You paid Sam $20.00')).toHaveLength(1);
      expect(storeRows()).toEqual([]);
    });

    it('shows the sent payment once while other changes still wait', async () => {
      const client = await settleOffline();
      rememberKey('pay-1', storeRows()[0]!.id);
      mockApi([sentRow, expense({})]);
      await refetch(client);
      await waitFor(() => expect(screen.queryByText('Not sent yet')).not.toBeInTheDocument());
      expect(screen.getAllByText('You paid Sam $20.00')).toHaveLength(1);
      // A new debt to the same person can be paid.
      expect(paidButton()).toBeEnabled();
    });

    it.each(['a read', 'a reload'])('counts a payment once after %s when the server has it but its answer was lost', async (how) => {
      const client = await settleOffline();
      const { id } = storeRows()[0]!;
      setWaiting([{ clientId: id, maybeSent: true, sentAt: Date.now() }]);
      if (how === 'a read') guardCrewRows(client);
      const listed = { ...sentRow, id: `pay-${how}`, description: 'Settlement payment', amount: '20.00', created_by: 'me', created_at: new Date().toISOString() };
      mockApi([listed, expense({})], { ...plan, balances: plan.balances.map((b) => ({ ...b, balance: 0 })), settlements: [] });
      try {
        await refetch(client);
        if (how === 'a reload') {
          localStorage.setItem('festie-offline-queue', JSON.stringify([{ clientId: id, type: 'api', url: '/crews/crew-1/expenses/settle', method: 'POST', status: 'pending', createdAt: Date.now(), maybeSent: true, sentAt: Date.now() }]));
          await act(() => showWaitingRows(client));
        }
        const lead = document.querySelector('.page-panes section')!;
        await waitFor(() => expect(lead).toHaveTextContent('$20.00'));
        expect(lead).not.toHaveTextContent('$40.00');
        expect(screen.getAllByText('You paid Sam $20.00')).toHaveLength(1);
        expect(screen.queryByText('Not sent yet')).not.toBeInTheDocument();
      } finally {
        setWaiting([]);
        localStorage.removeItem('festie-offline-queue');
      }
    });

    it('keeps a refused payment blocked until it is dismissed', async () => {
      const client = await settleOffline();
      const { id } = storeRows()[0]!;
      act(() =>
        useUIStore.setState({
          pendingSync: 0,
          failedSync: [{ clientId: id, label: 'Settle up', method: 'POST', url: '/x', error: 'no', at: 1 }],
        }),
      );
      await refetch(client);
      expect(paidButton()).toBeDisabled();
      await act(() => dismissFailed(id));
      expect(paidButton()).toBeEnabled();
      expect(screen.queryByText('You paid Sam $20.00')).not.toBeInTheDocument();
    });
  });

  it('removes my own expense after confirming', async () => {
    mockApi([expense({ paid_by: 'me', created_by: 'me', paid_by_name: 'Me' })]);
    const del = vi.spyOn(api, 'delete').mockResolvedValue({} as never);
    setup();
    await userEvent.click(await screen.findByRole('button', { name: /^Groceries/ }));
    await userEvent.click(await screen.findByRole('button', { name: /^Remove expense/ }));
    expect(del).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/crews/crew-1/expenses/e1'));
  });

  describe('focus after a confirmed removal', () => {
    const mine = (id: string, description: string, over: Record<string, unknown> = {}) =>
      expense({ id, description, paid_by: 'me', created_by: 'me', paid_by_name: 'Me', ...over });
    // Remove stands in the sheet that the row opens, so the focus comes back to the row.
    const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
    const confirmRemoval = async (name: string) => {
      (await screen.findByRole('button', { name: new RegExp(`^${name}`) })).focus();
      await userEvent.keyboard('{Enter}');
      screen.getByRole('button', { name: `Remove expense: ${name}` }).focus();
      await userEvent.keyboard('{Enter}');
      await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    };

    /** Online: the row stays until the refetch after the DELETE answers. Returns the step that answers it. */
    function mockOnline(rows: { id: string }[]) {
      let deleted: string | undefined;
      let answer!: () => void;
      const refetched = new Promise<void>((resolve) => (answer = resolve));
      vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
        if (path.endsWith('/settlement-plan')) return plan;
        if (deleted) await refetched;
        return rows.filter((r) => r.id !== deleted);
      }) as never);
      vi.spyOn(api, 'delete').mockImplementation((async (path: string) => {
        deleted = path.split('/').pop();
        return {};
      }) as never);
      return () => answer();
    }
    const mockQueued = () => vi.spyOn(api, 'delete').mockResolvedValue({ _optimistic: true } as never);

    it('moves to the next removable row once the online row is gone', async () => {
      const answerRefetch = mockOnline([mine('e1', 'Gas'), expense({ id: 'e2', description: 'Tickets' }), mine('e3', 'Ice')]);
      setup();
      await confirmRemoval('Gas');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(row('Gas')).toBeInTheDocument();
      expect(row('Ice')).not.toHaveFocus();

      answerRefetch();
      await waitFor(() => expect(screen.queryByText('Gas')).not.toBeInTheDocument());
      await waitFor(() => expect(row('Ice')).toHaveFocus());
    });

    it('moves to the previous row when a queued removal took the last one', async () => {
      mockApi([mine('e1', 'Gas'), mine('e2', 'Ice')]);
      mockQueued();
      setup();
      await confirmRemoval('Ice');
      await waitFor(() => expect(row('Gas')).toHaveFocus());
      expect(screen.queryByText('Ice')).not.toBeInTheDocument();
    });

    it('moves to Add expense when no removable row is left', async () => {
      mockApi([mine('e1', 'Gas'), expense({ id: 'e2', description: 'Tickets' })]);
      mockQueued();
      setup();
      await confirmRemoval('Gas');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Add expense' })).toHaveFocus());
    });

    it('moves to the next payment after Undo payment', async () => {
      const payment = (id: string, amount: number) =>
        mine(id, 'Settle up', { category: 'settlement', amount, split_with: ['sam'] });
      mockApi([mine('e1', 'Gas'), payment('p1', 5), payment('p2', 7)]);
      mockQueued();
      setup();
      await userEvent.click((await screen.findAllByRole('button', { name: /^Undo payment/ }))[0]!);
      await userEvent.click(await screen.findByRole('button', { name: 'Undo payment' }));
      await waitFor(() => expect(screen.getByRole('button', { name: /^Undo payment: .*7/ })).toHaveFocus());
      expect(screen.getAllByRole('button', { name: /^Undo payment/ })).toHaveLength(1);
    });

    it('leaves focus where the user moved it before the refetch answered', async () => {
      const answerRefetch = mockOnline([mine('e1', 'Gas'), mine('e2', 'Ice')]);
      setup();
      await confirmRemoval('Gas');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      const filterTab = screen.getByRole('tab', { name: 'Spent' });
      filterTab.focus();
      answerRefetch();
      await waitFor(() => expect(screen.queryByText('Gas')).not.toBeInTheDocument());
      expect(filterTab).toHaveFocus();
    });

    it('returns to the row on Cancel after the sheet with Remove has left', async () => {
      mockApi([mine('e1', 'Gas')]);
      setup();
      await userEvent.click(await screen.findByRole('button', { name: /^Gas/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Remove expense: Gas' }));
      await waitFor(() => expect(screen.queryByText('Remove expense: Gas')).not.toBeInTheDocument());
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(row('Gas')).toHaveFocus());
    });

    it('returns to the opener after a failed removal is cancelled', async () => {
      mockApi([mine('e1', 'Gas'), mine('e2', 'Ice')]);
      const del = vi.spyOn(api, 'delete').mockRejectedValue(new Error('boom'));
      setup();
      await confirmRemoval('Gas');
      await waitFor(() => expect(del).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled());
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(row('Gas')).toHaveFocus());
    });
  });

  it('adds an expense through the form', async () => {
    mockApi([]);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'e9' } as never);
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    await userEvent.type(screen.getByLabelText('Description'), 'Gas');
    await userEvent.type(screen.getByLabelText(/^Amount/), '60');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/crews/crew-1/expenses', {
        description: 'Gas',
        amount: 60,
        splitWith: ['me', 'sam'],
        category: 'other',
        planned: false,
        paidBy: 'me',
      }),
    );
  });

  it('keeps the amount another member saved while the edit form was open', async () => {
    mockApi([expense({ amount: '60.00' })]);
    const put = vi.spyOn(api, 'put').mockResolvedValue({ id: 'e1' } as never);
    const client = createTestQueryClient();
    renderWithQueryClient(<ExpensesTab crewId="crew-1" members={members} currentUserId="me" />, client);
    await userEvent.click(await screen.findByRole('button', { name: /^Groceries/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Edit expense: Groceries' }));
    act(() => {
      client.setQueryData(['expenses', 'crew-1'], [expense({ amount: '90.00' })]);
    });
    await userEvent.type(screen.getByLabelText('Description'), ' and ice');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/crews/crew-1/expenses/e1', {
        description: 'Groceries and ice',
        amount: 90,
        splitWith: ['me', 'sam'],
        category: 'food',
        planned: false,
      }),
    );
  });

  it('keeps what was typed in the add form while a row is edited', async () => {
    mockApi([expense({})]);
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    await userEvent.type(screen.getByLabelText('Description'), 'Gas money');
    // Each form is a sheet, so the add form closes before the row can be reached.
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    const row = await screen.findByRole('button', { name: /^Groceries/ });
    await userEvent.click(row);
    await userEvent.click(screen.getByRole('button', { name: 'Edit expense: Groceries' }));
    expect(screen.getByRole('heading', { name: 'Edit expense' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'New expense', hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add expense' })).not.toBeInTheDocument();
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(row).toHaveFocus());
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    expect(screen.getByRole('heading', { name: 'New expense' })).toBeVisible();
    expect(screen.getByLabelText('Description')).toHaveValue('Gas money');
  });

  it('opens an empty add form after the last expense was sent', async () => {
    mockApi([]);
    vi.spyOn(api, 'post').mockResolvedValue({ id: 'e9' } as never);
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    await userEvent.type(screen.getByLabelText('Description'), 'Gas');
    await userEvent.type(screen.getByLabelText(/^Amount/), '60');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    expect(screen.getByLabelText('Description')).toHaveValue('');
    expect(screen.getByLabelText(/^Amount/)).toHaveValue(null);
    expect(screen.getByLabelText(/^Amount/)).toHaveFocus();
  });

  describe('a change of crew', () => {
    const tab = (crewId: string) => <ExpensesTab crewId={crewId} members={members} currentUserId="me" />;
    const send = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
      await userEvent.type(screen.getByLabelText('Description'), 'Gas');
      await userEvent.type(screen.getByLabelText(/^Amount/), '60');
      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    };

    it('keeps an expense that failed in one crew out of the form of the next', async () => {
      mockApi([], { currency: 'USD', balances: [], settlements: [] });
      const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('boom'));
      const { rerender } = renderWithQueryClient(tab('crew-1'));
      await send();
      await waitFor(() => expect(post).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue('Gas'));
      await userEvent.click(screen.getByRole('button', { name: 'Close' }));
      rerender(tab('crew-2'));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
      expect(screen.getByLabelText('Description')).toHaveValue('');
      expect(screen.getByLabelText(/^Amount/)).toHaveValue(null);
    });

    it('writes a late answer into the list of the crew that it was sent for', async () => {
      mockApi([], { currency: 'USD', balances: [], settlements: [] });
      let answer!: (row: unknown) => void;
      vi.spyOn(api, 'post').mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
      const client = createTestQueryClient();
      const { rerender } = renderWithQueryClient(tab('crew-1'), client);
      await send();
      rerender(tab('crew-2'));
      await waitFor(() => expect(client.getQueryData(['expenses', 'crew-2'])).toEqual([]));
      await act(async () => answer(expense({ id: 'e9', description: 'Gas' })));
      const names = (crewId: string) => client.getQueryData<{ id: string }[]>(['expenses', crewId])!.map((e) => e.id);
      expect([names('crew-1'), names('crew-2')]).toEqual([['e9'], []]);
    });
  });

  it('filters the ledger between actual and planned and tracks aria-selected', async () => {
    mockApi([expense({}), expense({ id: 'e2', description: 'Tent budget', planned: true, amount: 100 })]);
    setup();
    const tablist = await screen.findByRole('tablist', { name: 'Filter expenses' });
    expect(tablist.querySelectorAll('[role="tab"]')).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'Spent' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(screen.queryByText('Tent budget')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Planned' }));
    expect(screen.getByRole('tab', { name: 'Planned' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Spent' })).toHaveAttribute('aria-selected', 'false');
    expect(await screen.findByText('Tent budget')).toBeInTheDocument();
    expect(screen.queryByText('Groceries')).not.toBeInTheDocument();
  });

  it('switches the settle-up tablist to the per-member balances', async () => {
    mockApi([expense({})]);
    setup();
    const everyone = await screen.findByRole('tab', { name: "Everyone's balance" });
    // My one payment leads the page, so the list opens on the balances and nothing stands twice.
    expect(everyone).toHaveAttribute('aria-selected', 'true');
    const fewest = screen.getByRole('tab', { name: 'Fewest payments' });
    await userEvent.click(fewest);
    expect(fewest).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('You owe Sam $20.00')).toBeInTheDocument();
    await userEvent.click(everyone);
    expect(everyone).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('You owe Sam $20.00')).not.toBeInTheDocument();
    expect(screen.getByText('You owe $20.00')).toBeInTheDocument();
    expect(screen.getByText('sam is owed $20.00')).toBeInTheDocument();
  });

  it('moves between filter tabs with ArrowRight', async () => {
    mockApi([expense({})]);
    setup();
    const spent = await screen.findByRole('tab', { name: 'Spent' });
    spent.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Planned' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Planned' })).toHaveAttribute('aria-selected', 'true');
  });

  it('moves between settle-up tabs with ArrowRight', async () => {
    mockApi([expense({})]);
    setup();
    const fewest = await screen.findByRole('tab', { name: 'Fewest payments' });
    fewest.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: "Everyone's balance" })).toHaveFocus();
    expect(screen.getByRole('tab', { name: "Everyone's balance" })).toHaveAttribute('aria-selected', 'true');
  });

  it('says all settled up when the plan has no transfer for me', async () => {
    mockApi([expense({})], {
      currency: 'USD',
      balances: [{ userId: 'sam', username: 'sam', balance: 0.5 }],
      settlements: [],
    });
    setup();
    expect(await screen.findByText("You're all settled up.")).toBeInTheDocument();
  });

  describe('Remind', () => {
    const owedToMe = {
      currency: 'USD',
      balances: [
        { userId: 'me', username: 'me', balance: 20 },
        { userId: 'sam', username: 'sam', balance: -20 },
      ],
      settlements: [
        { fromUserId: 'sam', fromName: 'Sam', toUserId: 'me', toName: 'Me', amountCents: 2000, amount: 20, payeeHandles: {} },
      ],
    };

    it('turns into a disabled Reminded today after a reminder is sent', async () => {
      mockApi([expense({})], owedToMe);
      const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
      setup();
      await userEvent.click(await screen.findByRole('button', { name: 'Remind Sam' }));
      expect(await screen.findByRole('button', { name: 'Reminded today' })).toBeDisabled();
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('keeps Reminded today after leaving the tab and coming back', async () => {
      mockApi([expense({})], owedToMe);
      vi.spyOn(api, 'post').mockResolvedValue({} as never);
      const first = setup();
      await userEvent.click(await screen.findByRole('button', { name: 'Remind Sam' }));
      await screen.findByRole('button', { name: 'Reminded today' });
      first.unmount();
      setup();
      expect(await screen.findByRole('button', { name: 'Reminded today' })).toBeDisabled();
    });

    it('does the same when the server says that person was already reminded today', async () => {
      mockApi([expense({})], owedToMe);
      const conflict = Object.assign(new Error('You already reminded Sam today.'), {
        name: 'ApiClientError',
        status: 409,
      });
      vi.spyOn(api, 'post').mockRejectedValue(conflict);
      setup();
      await userEvent.click(await screen.findByRole('button', { name: 'Remind Sam' }));
      expect(await screen.findByRole('button', { name: 'Reminded today' })).toBeDisabled();
    });
  });
});
