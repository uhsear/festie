import { useRef } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import { QUEUED_WRITE_MESSAGE } from '@festie/shared/utils/crewWrites';
import PollsTab from './PollsTab';

const { apiGet, apiPost, toast, toastError } = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  toast: vi.fn(),
  toastError: vi.fn(),
}));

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
    useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(festivalState),
    useFestival: () => ({ getStageName: () => 'Main' }),
  };
});
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));
vi.mock('../../hooks/useHaptics', () => ({ useHaptics: () => ({ select: vi.fn(), warning: vi.fn() }) }));
const lineupSet = (id: string) => ({ id, artist: `Act ${id}`, dayIndex: 0, startTime: '21:00', endTime: '22:00', stageId: 's1' });
const festivalState = {
  currentFestival: { id: 'f1' },
  sets: [lineupSet('a'), lineupSet('b')],
  days: [{ label: 'Fri', date: '2099-06-12' }],
};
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

/** What the api client answers when it queued the POST: the request body with a client id. */
const answerQueued = () =>
  apiPost.mockImplementation(async (_url: string, body: object) => ({ ...body, id: 'queued-1', _optimistic: true }));

async function openScheduleFormAndFill(question: string) {
  fireEvent.click(await screen.findByRole('button', { name: /Which set\?/ }));
  fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|21:00' } });
  fireEvent.change(screen.getByLabelText('Question'), { target: { value: question } });
  fireEvent.click(screen.getByRole('button', { name: 'At set start' }));
  fireEvent.click(screen.getByLabelText('Allow more than one answer'));
}

describe('PollsTab create queued offline', () => {
  it('keeps the close time and multi-answer setting of a plain poll on its queued row', async () => {
    answerQueued();
    const qc = createTestQueryClient();
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />, qc);
    await openFormAndFill('Where to?');
    fireEvent.click(screen.getByRole('button', { name: '1 hour' }));
    fireEvent.click(screen.getByLabelText('Allow more than one answer'));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(screen.getByTestId('poll')).toHaveAttribute('data-id', 'queued-1'));
    expect(qc.getQueryData(['polls', 'c1'])).toEqual([
      {
        ...serverPoll('queued-1', 'Where to?'),
        closes_at: apiPost.mock.calls[0]![1].closesAt,
        created_at: expect.any(String),
        multi_answer: true,
        set_refs: null,
        _optimistic: true,
      },
    ]);
    expect(apiPost.mock.calls[0]![1].closesAt).toEqual(expect.any(String));
    expect(apiPost.mock.calls[0]![1]).not.toHaveProperty('setRefs');
    expect(toast).toHaveBeenCalledWith(QUEUED_WRITE_MESSAGE, 'info');
  });

  it('shows a schedule poll once, with its set links, and says it is saved on the device', async () => {
    answerQueued();
    const qc = createTestQueryClient();
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />, qc);
    await openScheduleFormAndFill('Which act?');
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule poll' }));

    await waitFor(() => expect(screen.getByTestId('poll')).toHaveAttribute('data-id', 'queued-1'));
    const meetAt = new Date('2099-06-12T21:00:00').toISOString();
    const setRefs = ['a', 'b'].map((id) => ({ setId: id, label: `Act ${id}`, stageReference: 'Main', meetAt }));
    expect(apiPost.mock.calls[0]![1]).toMatchObject({ options: ['Act a', 'Act b'], setRefs });
    expect(qc.getQueryData(['polls', 'c1'])).toEqual([
      {
        ...serverPoll('queued-1', 'Which act?'),
        options: ['Act a', 'Act b'],
        closes_at: meetAt,
        created_at: expect.any(String),
        multi_answer: true,
        set_refs: setRefs,
        _optimistic: true,
      },
    ]);
    expect(toast.mock.calls).toEqual([[QUEUED_WRITE_MESSAGE, 'info']]);
    await waitFor(() => expect(screen.queryByLabelText('Timeslot')).not.toBeInTheDocument());
  });
});

describe('PollsTab schedule poll', () => {
  it('swaps in the real poll, closes the composer and says it was created', async () => {
    const post = deferred<unknown>();
    apiPost.mockReturnValueOnce(post.promise);
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />);
    await openScheduleFormAndFill('Which act?');
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule poll' }));
    await screen.findByTestId('poll');
    // A second tap while the POST is open must not send the poll twice.
    fireEvent.submit(screen.getByLabelText('Timeslot').closest('form')!);

    await act(async () => post.resolve({ poll: serverPoll('poll-real', 'Which act?') }));

    await waitFor(() => expect(screen.queryByLabelText('Timeslot')).not.toBeInTheDocument());
    expect(screen.getByTestId('poll')).toHaveAttribute('data-id', 'poll-real');
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls).toEqual([['Schedule poll created', 'success']]);
  });

  it('keeps the composer and what was typed when the POST fails, and does not open the plain form', async () => {
    apiPost.mockRejectedValueOnce(new Error('boom'));
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />);
    await openScheduleFormAndFill('Which act?');
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule poll' }));

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('poll')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Timeslot')).toHaveValue('0|21:00');
    expect(screen.getByLabelText('Question')).toHaveValue('Which act?');
    expect(screen.getByLabelText('Allow more than one answer')).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Question')).not.toBeInTheDocument();
  });
});
