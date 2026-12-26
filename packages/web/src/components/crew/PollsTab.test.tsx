import { describe, it, expect, vi, afterEach } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import PollsTab from './PollsTab';

const { apiGet, apiPost, closePoll, nudgePoll, toast, realItem, crewMembers } = vi.hoisted(() => ({
  /** When on, the tab draws the real PollItem in place of the stand-in. */
  realItem: { on: false },
  crewMembers: [] as { userId: string; name: string }[],
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  closePoll: vi.fn(),
  nudgePoll: vi.fn(),
  toast: vi.fn(),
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
      (sel: (s: Record<string, unknown>) => unknown) => sel({ closePoll, activeCrew: { id: 'c1', festivalId: 'f-crew', members: crewMembers } }),
      { getState: () => ({ meetingPoints: [], nudgePoll }) },
    ),
    useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ currentFestival: { id: 'f1' } }),
  };
});
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError: vi.fn() }) }));
vi.mock('../../hooks/useHaptics', () => ({ useHaptics: () => ({ select: vi.fn(), warning: vi.fn() }) }));
vi.mock('./PollItem', async (orig) => {
  const { default: PollItem } = await orig<typeof import('./PollItem')>();
  return {
    default: (props: import('./PollItem').PollItemProps) => {
      if (realItem.on) return <PollItem {...props} />;
      const { poll: p, onClose, onVote, onNudge } = props;
      return (
        <>
          <button onClick={() => onClose(p.id)}>{`end ${p.id}`}</button>
          <button onClick={() => onVote(p.id, 1)}>{`vote ${p.id}`}</button>
          {onNudge && <button onClick={() => onNudge(p.id)}>{`remind ${p.id}`}</button>}
          <span data-testid={`votes-${p.id}`}>{p.votes.map((v) => v.option).join(',')}</span>
        </>
      );
    },
  };
});
vi.mock('./SchedulePollComposer', () => ({ default: () => <div /> }));

const poll = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  crew_id: 'c1',
  created_by: 'u1',
  question: 'q',
  options: ['a', 'b'],
  votes: [],
  closes_at: null,
  closed: false,
  created_at: '2026-01-01T00:00:00Z',
  ...extra,
});

function renderTab() {
  return renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />);
}

const offlineError = () =>
  Object.assign(new Error('Failed to fetch'), { name: 'ApiClientError', status: 0, isNetworkError: true });
const serverError = () => Object.assign(new Error('upstream exploded'), { name: 'ApiClientError', status: 503 });
const OFFLINE_COPY = "You're offline. Check your connection and try again.";
const SERVER_COPY = 'Something went wrong on our side. Try again in a minute.';

describe('PollsTab offline cold open', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('shows an offline state, not "No polls yet", when the query is paused', () => {
    onlineManager.setOnline(false);
    renderTab();
    expect(screen.getByText("You're offline")).toBeInTheDocument();
    expect(screen.queryByText('No polls yet')).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

describe('PollsTab load failure', () => {
  it('renders one loading status while polls load', () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    renderTab();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('says the device is offline when the load fails offline', async () => {
    apiGet.mockRejectedValue(offlineError());
    renderTab();
    expect(await screen.findByText("Couldn't load polls")).toBeInTheDocument();
    expect(screen.getByText(OFFLINE_COPY)).toBeInTheDocument();
  });

  it('says the server failed when the load fails with a 5xx', async () => {
    apiGet.mockRejectedValue(serverError());
    renderTab();
    expect(await screen.findByText(SERVER_COPY)).toBeInTheDocument();
    expect(screen.queryByText(/upstream exploded/)).not.toBeInTheDocument();
  });
});

describe('PollsTab cap', () => {
  it('disables every create button at 3 open polls and shows the cap text', async () => {
    apiGet.mockResolvedValue({ polls: [poll('1'), poll('2'), poll('3')] });
    renderTab();
    const create = await screen.findByRole('button', { name: /Create poll/ });
    expect(create).toBeDisabled();
    expect(screen.getByRole('button', { name: /Which set\?/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Meet where\?/ })).toBeDisabled();
    expect(screen.getByText('Close a poll to start another. A crew can have 3 open polls.')).toBeInTheDocument();
  });

  it('does not count an expired poll', async () => {
    apiGet.mockResolvedValue({ polls: [poll('1'), poll('2'), poll('3', { closes_at: '2020-01-01T00:00:00Z' })] });
    renderTab();
    const create = await screen.findByRole('button', { name: /Create poll/ });
    expect(create).toBeEnabled();
    expect(screen.queryByText(/Close a poll to start another/)).not.toBeInTheDocument();
  });
});

describe('PollsTab failed refetch', () => {
  it('keeps cached polls and shows a retry note instead of the error card', async () => {
    apiGet.mockResolvedValueOnce({ polls: [poll('1')] });
    const qc = createTestQueryClient();
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />, qc);
    await screen.findByRole('button', { name: /Create poll/ });
    apiGet.mockRejectedValueOnce(new Error('offline'));
    await act(() => qc.refetchQueries({ queryKey: ['polls', 'c1'] }));
    expect(await screen.findByText(/Showing saved data/)).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load polls")).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create poll/ })).toBeInTheDocument();
  });
});

describe('PollsTab reminder', () => {
  it('marks the poll as reminded at once, and leaves the words to the poll, not to a toast as well', async () => {
    apiGet.mockResolvedValueOnce({ polls: [poll('p1'), poll('p2')] }).mockReturnValue(new Promise(() => {}));
    nudgePoll.mockResolvedValue(1);
    const qc = createTestQueryClient();
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner />, qc);
    fireEvent.click(await screen.findByRole('button', { name: 'remind p1' }));
    const nudged = () => qc.getQueryData<{ nudged_at?: string }[]>(['polls', 'c1'])?.map((p) => p.nudged_at);
    await waitFor(() => expect(nudged()?.[0]).toBeTruthy());
    expect(nudged()?.[1]).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();
  });

  it('sends one reminder for two quick presses', async () => {
    realItem.on = true;
    crewMembers.push({ userId: 'u2', name: 'Two' });
    try {
      apiGet.mockResolvedValue({ polls: [poll('p1')] });
      nudgePoll.mockClear();
      nudgePoll.mockReturnValue(new Promise(() => {}));
      renderTab();
      const remind = await screen.findByRole('button', { name: 'Remind 1 person' });
      await userEvent.click(remind);
      await userEvent.click(remind);
      expect(nudgePoll).toHaveBeenCalledTimes(1);
      expect(remind).toHaveAttribute('aria-disabled', 'true');
    } finally {
      realItem.on = false;
      crewMembers.length = 0;
    }
  });
});

describe('PollsTab vote', () => {
  it('shows the vote at once and rolls it back when the request fails', async () => {
    apiGet.mockResolvedValue({ polls: [poll('1')] });
    let reject!: (e: Error) => void;
    apiPost.mockReturnValue(new Promise((_, r) => (reject = r)));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'vote 1' }));
    await waitFor(() => expect(screen.getByTestId('votes-1')).toHaveTextContent('1'));
    await act(async () => reject(new Error('nope')));
    await waitFor(() => expect(screen.getByTestId('votes-1')).toBeEmptyDOMElement());
  });
});

describe('PollsTab end poll', () => {
  it('says a schedule poll creates a meeting point, and skips the reminder when the crew festival is not the open one', async () => {
    closePoll.mockResolvedValue(undefined);
    apiGet.mockResolvedValue({ polls: [poll('s1', { set_refs: [{ setId: 'x' }, null] }), poll('p1')] });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'end s1' }));
    expect(await screen.findByText(/becomes a meeting point/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'End poll' }));
    await waitFor(() => expect(closePoll).toHaveBeenCalled());
    // f-crew is not the open festival (f1): a reminder would land in f1's profile, so none is seeded.
    expect(closePoll.mock.calls[0]![2]).toMatchObject({ festivalId: undefined });
  });

  it('keeps the short copy for a plain poll', async () => {
    apiGet.mockResolvedValue({ polls: [poll('p1')] });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'end p1' }));
    expect(await screen.findByText('Voting stops and everyone sees the result.')).toBeInTheDocument();
    expect(screen.queryByText(/becomes a meeting point/)).not.toBeInTheDocument();
  });

  it('glides the rows above and fades the ended poll in while Decided is open', async () => {
    const animate = vi.fn();
    Element.prototype.animate = animate;
    // A column of 100 px rows.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, [...document.querySelectorAll('li')].indexOf(this as HTMLLIElement) * 100, 300, 90);
    });
    try {
      const old = poll('d1', { closed: true, closed_at: '2026-01-02T00:00:00Z' });
      closePoll.mockResolvedValue(undefined);
      apiGet.mockResolvedValue({ polls: [poll('p1'), poll('p2'), old] });
      renderTab();
      fireEvent.click(await screen.findByRole('button', { name: 'Decided (1)' }));
      fireEvent.click(screen.getByRole('button', { name: 'end p1' }));
      animate.mockClear();
      apiGet.mockResolvedValue({ polls: [poll('p1', { closed: true, closed_at: '2026-01-03T00:00:00Z' }), poll('p2'), old] });
      fireEvent.click(await screen.findByRole('button', { name: 'End poll' }));
      await screen.findByRole('button', { name: 'Decided (2)' });
      const moves = animate.mock.calls.map(([frames], i) => [
        (animate.mock.contexts[i] as HTMLElement).querySelector('button')!.textContent,
        frames.translate?.[0] ?? `opacity ${frames.opacity.join('-')}`,
      ]);
      expect(moves).toEqual([
        ['end p2', '0px 100px'],
        ['Decided (2)', '0px 100px'],
        ['end p1', 'opacity 0-1'],
      ]);
    } finally {
      vi.restoreAllMocks();
      Reflect.deleteProperty(Element.prototype, 'animate');
    }
  });
});

describe('PollsTab once the festival is over', () => {
  it('offers no new poll and no reminder, and keeps the open poll with its votes', async () => {
    apiGet.mockResolvedValue({ polls: [poll('p1')] });
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner ended />);
    expect(await screen.findByRole('button', { name: 'end p1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'vote p1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'remind p1' })).not.toBeInTheDocument();
    for (const name of [/Create poll/, /Which set\?/, /Meet where\?/])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(screen.queryByText(/read-only/)).not.toBeInTheDocument();
  });

  it('does not ask for a first poll', async () => {
    apiGet.mockResolvedValue({ polls: [] });
    renderWithQueryClient(<PollsTab crewId="c1" currentUserId="u1" isOwner ended />);
    expect(await screen.findByText('No polls')).toBeInTheDocument();
    expect(screen.queryByText('Ask the crew something.')).not.toBeInTheDocument();
  });
});

describe('PollsTab composer limits', () => {
  it('caps the question at 500 and each option at 200 characters, matching the server schema', async () => {
    apiGet.mockResolvedValue({ polls: [] });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Create poll/ }));
    expect(screen.getByLabelText('Question')).toHaveAttribute('maxLength', '500');
    expect(screen.getByLabelText('Option 1')).toHaveAttribute('maxLength', '200');
    expect(screen.getByLabelText('Option 2')).toHaveAttribute('maxLength', '200');
  });
});
