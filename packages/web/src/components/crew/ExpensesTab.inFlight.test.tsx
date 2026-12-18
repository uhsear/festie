import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@festie/shared';
import { useCrewStore } from '@festie/shared/stores';
import ExpensesTab from './ExpensesTab';

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError, toastUndo: vi.fn() }),
}));

const members = [
  { userId: 'me', username: 'me', name: 'Me' },
  { userId: 'sam', username: 'sam', name: 'Sam' },
];
const emptyPlan = { currency: 'USD', balances: [], settlements: [] };
const created = {
  id: 'exp-real',
  crew_id: 'crew-1',
  paid_by: 'me',
  created_by: 'me',
  description: 'Gas',
  amount: 60,
  split_with: ['me', 'sam'],
  split_amounts: null,
  category: 'other',
  planned: false,
  created_at: '2026-07-01T00:00:00Z',
};

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let get: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.restoreAllMocks();
  toastError.mockClear();
  useCrewStore.setState({ activeCrew: { id: 'crew-1', owner: 'sam' }, remindedOn: {} } as never);
  get = vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path.endsWith('/settlement-plan') ? emptyPlan : []) as never);
});

async function submitExpense() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ExpensesTab crewId="crew-1" members={members} currentUserId="me" />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  await userEvent.type(screen.getByLabelText('Description'), 'Gas');
  await userEvent.type(screen.getByLabelText(/^Amount/), '60');
  await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
}

const paths = () => (get.mock.calls as unknown as [string][]).map(([path]) => path);
const listFetches = () => paths().filter((path) => path === '/crews/crew-1/expenses').length;
const planFetches = () => paths().filter((path) => path.endsWith('/settlement-plan')).length;

describe('ExpensesTab create in flight', () => {
  it('shows the expense and closes the form before the POST answers', async () => {
    const post = deferred<unknown>();
    vi.spyOn(api, 'post').mockReturnValueOnce(post.promise as never);
    await submitExpense();

    expect(await screen.findByText('Gas')).toBeInTheDocument();
    expect(screen.queryByText('New expense')).not.toBeInTheDocument();
    // In flight is not queued: no "Not sent yet" marker.
    expect(screen.queryByText('Not sent yet')).not.toBeInTheDocument();
    post.resolve(created);
  });

  it('settles with the answer, refetches the plan and never the list', async () => {
    const post = deferred<unknown>();
    vi.spyOn(api, 'post').mockReturnValueOnce(post.promise as never);
    await submitExpense();
    await screen.findByText('Gas');
    const lists = listFetches();
    const plans = planFetches();

    await act(async () => post.resolve(created));

    await waitFor(() => expect(planFetches()).toBeGreaterThan(plans));
    expect(listFetches()).toBe(lists);
    expect(screen.getAllByText('Gas')).toHaveLength(1);
  });

  it('removes the row, reports the error and hands the typed form back when the POST fails', async () => {
    const post = deferred<unknown>();
    vi.spyOn(api, 'post').mockReturnValueOnce(post.promise as never);
    await submitExpense();
    await screen.findByText('Gas');

    await act(async () => post.reject(new Error('boom')));

    await waitFor(() => expect(screen.queryByText('Gas')).not.toBeInTheDocument());
    expect(toastError).toHaveBeenCalled();
    // The form reopens as typed, in add mode, so the user can send it again.
    expect(screen.getByText('New expense')).toBeInTheDocument();
    expect(screen.getByLabelText('Description')).toHaveValue('Gas');
    expect(screen.getByLabelText(/^Amount/)).toHaveValue(60);
  });
});
