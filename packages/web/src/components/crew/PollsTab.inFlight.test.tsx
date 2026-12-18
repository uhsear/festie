import { useRef } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import PollsTab from './PollsTab';

const { apiGet, apiPost, toastError } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), toastError: vi.fn() }));

vi.mock('@festie/shared/services/api', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/services/api')>()),
  api: { get: apiGet, post: apiPost },
}));
vi.mock('@festie/shared', async (orig) => {
  const actual = await orig<typeof import('@festie/shared')>();
  return {
    ...actual,
    useCrewStore: Object.assign(
      (sel: (s: Record<string, unknown>) => unknown) => sel({ closePoll: vi.fn(), activeCrew: { id: 'c1', festivalId: 'f1', members: [] } }),
      { getState: () => ({ meetingPoints: [] }) },
    ),
    useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ currentFestival: { id: 'f1' } }),
  };
});
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError }) }));
vi.mock('../../hooks/useHaptics', () => ({ useHaptics: () => ({ select: vi.fn(), warning: vi.fn() }) }));
let mounts = 0;
vi.mock('./PollItem', () => {
  // One number per mounted element: it only changes when React remounts the row.
  function PollItemStub({ poll: p, isVotePending }: { poll: { id: string; question: string }; isVotePending: boolean }) {
    const instance = useRef(++mounts);
    return (
      <div data-testid="poll" data-instance={instance.current} data-id={p.id} data-busy={String(isVotePending)}>
        {p.question}
      </div>
    );
  }
  return { default: PollItemStub };
});
vi.mock('./SchedulePollComposer', () => ({ default: () => <div /> }));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const serverPoll = (id: string, question: string) => ({
  id,
  crew_id: 'c1',
  created_by: 'u1',
  question,
  options: ['Opt 1', 'Opt 2'],
  votes: [],
  closes_at: null,
  closed: false,
  created_at: '2026-01-01T00:00:00Z',
});

async function openFormAndFill(question: string) {
  fireEvent.click(await screen.findByRole('button', { name: /Create poll/ }));
  fireEvent.change(screen.getByLabelText('Question'), { target: { value: question } });
  fireEvent.change(screen.getByLabelText('Option 1'), { target: { value: 'Opt 1' } });
  fireEvent.change(screen.getByLabelText('Option 2'), { target: { value: 'Opt 2' } });
}

beforeEach(() => {
  vi.clearAllMocks();
  apiGet.mockResolvedValue({ polls: [] });
});

describe('PollsTab create in flight', () => {
  it('shows the poll and closes the form before the POST answers', async () => {
    const post = deferred<unknown>();
    apiPost.mockReturnValueOnce(post.promise);
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />);
    await openFormAndFill('Where to?');

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    const row = await screen.findByTestId('poll');
    expect(row).toHaveTextContent('Where to?');
    // No "Not sent yet" state: that one means queued offline. Voting waits for the answer.
    expect(row).toHaveAttribute('data-busy', 'true');
    expect(screen.queryByLabelText('Question')).not.toBeInTheDocument();
    expect(apiPost).toHaveBeenCalledTimes(1);
    post.resolve({ poll: serverPoll('poll-real', 'Where to?') });
  });

  it('swaps in the real poll without remounting the row and without refetching the list', async () => {
    const post = deferred<unknown>();
    apiPost.mockReturnValueOnce(post.promise);
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />);
    await openFormAndFill('Where to?');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const before = await screen.findByTestId('poll');
    const instance = before.getAttribute('data-instance');
    const listFetches = apiGet.mock.calls.length;

    await act(async () => post.resolve({ poll: serverPoll('poll-real', 'Where to?') }));

    await waitFor(() => expect(screen.getByTestId('poll')).toHaveAttribute('data-id', 'poll-real'));
    expect(screen.getByTestId('poll')).toHaveAttribute('data-instance', instance!);
    expect(screen.getByTestId('poll')).toHaveAttribute('data-busy', 'false');
    expect(screen.getAllByTestId('poll')).toHaveLength(1);
    expect(apiGet).toHaveBeenCalledTimes(listFetches);
  });

  it('removes the row, hands the typed poll back and reports the error when the POST fails', async () => {
    const post = deferred<unknown>();
    apiPost.mockReturnValueOnce(post.promise);
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />);
    await openFormAndFill('Where to?');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByTestId('poll');

    await act(async () => post.reject(new Error('boom')));

    await waitFor(() => expect(screen.queryByTestId('poll')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Question')).toHaveValue('Where to?');
    expect(screen.getByLabelText('Option 2')).toHaveValue('Opt 2');
    expect(toastError).toHaveBeenCalled();
  });

  it('keeps the row when the list reloads while the POST is open', async () => {
    const post = deferred<unknown>();
    apiPost.mockReturnValueOnce(post.promise);
    const qc = createTestQueryClient();
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />, qc);
    await openFormAndFill('Where to?');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByTestId('poll');

    // A socket echo or window focus refetches the list; the server has not answered our POST yet.
    apiGet.mockResolvedValue({ polls: [serverPoll('other', 'Someone else')] });
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['polls', 'c1'] });
    });
    await waitFor(() =>
      expect(screen.getAllByTestId('poll').map((n) => n.textContent)).toEqual(['Where to?', 'Someone else']),
    );

    apiGet.mockResolvedValue({ polls: [serverPoll('poll-real', 'Where to?'), serverPoll('other', 'Someone else')] });
    await act(async () => post.resolve({ poll: serverPoll('poll-real', 'Where to?') }));
    await waitFor(() =>
      expect(screen.getAllByTestId('poll').map((n) => n.getAttribute('data-id'))).toEqual(['poll-real', 'other']),
    );
  });
});
