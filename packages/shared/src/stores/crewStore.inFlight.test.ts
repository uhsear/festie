/**
 * In-flight rows: an online crew create puts a placeholder in the list before the POST
 * answers, then swaps in the real row at the same index under the same React key.
 * The offline `_optimistic` path ("Not sent yet") is covered by crewStore.offline.test.ts.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useCrewStore } from './crewStore';
import { useAuthStore } from './authStore';
import { api } from '../services/api';
import { isInFlight, rowKey } from '../utils/inFlightRows';
import type { CrewMeetingPoint, CrewPackingItem, CrewPoll } from '../types/domain';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const poll = (id: string, extra: Partial<CrewPoll> = {}): CrewPoll => ({
  id,
  crew_id: 'crew-1',
  created_by: 'me',
  question: 'Q',
  options: ['a', 'b'],
  votes: [],
  closes_at: null,
  closed: false,
  created_at: '2026-01-01T00:00:00Z',
  ...extra,
});
const item = (id: string, claimed = false): CrewPackingItem => ({
  id,
  crew_id: 'crew-1',
  created_by: 'me',
  label: id,
  brought_by: claimed ? 'me' : null,
  claimed,
  created_at: '2026-01-01T00:00:00Z',
});
const point = (id: string, type: string, meet_at: string | null = null): CrewMeetingPoint =>
  ({ id, crew_id: 'crew-1', created_by: 'me', label: id, location: 'x', type, meet_at, active: true, created_at: '2026-01-01T00:00:00Z' }) as CrewMeetingPoint;

beforeEach(() => {
  useCrewStore.setState({
    activeCrew: null,
    crewMembers: [],
    polls: [],
    meetingPoints: [],
    packingItems: [],
    expenses: [],
    expenseBalances: [],
    error: null,
    sectionStatus: { polls: 'idle', meetingPoints: 'idle', packing: 'idle', rides: 'idle', expenses: 'idle' },
  });
  useAuthStore.setState({ user: { id: 'me', username: 'me' } as never });
  vi.clearAllMocks();
});

describe('createPoll in flight', () => {
  const request = { question: 'Q', options: ['a', 'b'], multiAnswer: false };

  it('shows the poll before the POST answers, then settles it in place under the same key', async () => {
    useCrewStore.setState({ polls: [poll('older')] });
    const post = deferred<{ poll: CrewPoll }>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);

    const created = useCrewStore.getState().createPoll('crew-1', request);
    const [placeholder, older] = useCrewStore.getState().polls;
    expect(older!.id).toBe('older');
    expect(isInFlight(placeholder)).toBe(true);
    // Not the offline "Not sent yet" state, so nothing marks it and dropOptimistic keeps it.
    expect(placeholder!._optimistic).toBeUndefined();
    const keyWhileInFlight = rowKey(placeholder!);

    post.resolve({ poll: poll('poll-real') });
    await created;
    const [settled] = useCrewStore.getState().polls;
    expect(useCrewStore.getState().polls).toHaveLength(2);
    expect(settled!.id).toBe('poll-real');
    expect(isInFlight(settled)).toBe(false);
    expect(rowKey(settled!)).toBe(keyWhileInFlight);
  });

  it('removes the row and reports the error when the POST fails', async () => {
    useCrewStore.setState({ polls: [poll('older')] });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('boom'));
    await expect(useCrewStore.getState().createPoll('crew-1', request)).rejects.toThrow('boom');
    expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['older']);
    expect(useCrewStore.getState().error).toBe('boom');
  });

  it('keeps the row when a reload lands while the POST is open', async () => {
    const post = deferred<{ poll: CrewPoll }>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    const created = useCrewStore.getState().createPoll('crew-1', request);

    vi.mocked(api.get).mockResolvedValueOnce({ polls: [poll('older')] });
    await useCrewStore.getState().loadPolls('crew-1');
    expect(useCrewStore.getState().polls.map((p) => isInFlight(p))).toEqual([true, false]);

    post.resolve({ poll: poll('poll-real') });
    await created;
    expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['poll-real', 'older']);
  });

  it('does not duplicate the row when a reload already holds the created poll', async () => {
    const post = deferred<{ poll: CrewPoll }>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    const created = useCrewStore.getState().createPoll('crew-1', request);

    vi.mocked(api.get).mockResolvedValueOnce({ polls: [poll('poll-real'), poll('older')] });
    await useCrewStore.getState().loadPolls('crew-1');
    post.resolve({ poll: poll('poll-real') });
    await created;
    expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['poll-real', 'older']);
  });

  it('turns the placeholder into the queued row in place when the write is queued offline', async () => {
    useCrewStore.setState({ polls: [poll('older')] });
    vi.mocked(api.post).mockImplementationOnce((async (_path: string, _body: unknown, opts: { onOptimisticCreate: (r: unknown) => void }) => {
      const queued = { ...request, id: 'POST:/crews/crew-1/polls:abc', _optimistic: true };
      opts.onOptimisticCreate(queued);
      return queued;
    }) as never);
    const result = await useCrewStore.getState().createPoll('crew-1', request);
    const { polls } = useCrewStore.getState();
    expect(polls.map((p) => p.id)).toEqual(['POST:/crews/crew-1/polls:abc', 'older']);
    expect(polls[0]!._optimistic).toBe(true);
    expect(isInFlight(polls[0])).toBe(false);
    expect(result._optimistic).toBe(true);
  });
});

describe('createPackingItem in flight', () => {
  it('shows an unclaimed item at the end of the unclaimed group, as the server sorts it', async () => {
    useCrewStore.setState({ packingItems: [item('a'), item('b'), item('c', true)] });
    const post = deferred<{ item: CrewPackingItem }>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    const created = useCrewStore.getState().createPackingItem('crew-1', { label: 'Tent' });
    expect(useCrewStore.getState().packingItems.map((i) => i.id).slice(0, 2)).toEqual(['a', 'b']);
    const placeholder = useCrewStore.getState().packingItems[2]!;
    expect(isInFlight(placeholder)).toBe(true);
    expect(useCrewStore.getState().packingItems[3]!.id).toBe('c');

    post.resolve({ item: { ...item('pack-real'), label: 'Tent' } });
    await created;
    const ids = useCrewStore.getState().packingItems.map((i) => i.id);
    expect(ids).toEqual(['a', 'b', 'pack-real', 'c']);
    expect(rowKey(useCrewStore.getState().packingItems[2]!)).toBe(rowKey(placeholder));
  });

  it('puts a claimed item last', async () => {
    useCrewStore.setState({ packingItems: [item('a'), item('c', true)] });
    const post = deferred<{ item: CrewPackingItem }>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    const created = useCrewStore.getState().createPackingItem('crew-1', { label: 'Tent', claimed: true });
    const list = useCrewStore.getState().packingItems;
    expect(list.map((i) => i.id).slice(0, 2)).toEqual(['a', 'c']);
    expect(isInFlight(list[2])).toBe(true);
    expect(list[2]!.brought_by).toBe('me');
    post.resolve({ item: item('pack-real', true) });
    await created;
  });

  it('removes the row when the POST fails', async () => {
    useCrewStore.setState({ packingItems: [item('a')] });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
    await expect(useCrewStore.getState().createPackingItem('crew-1', { label: 'Tent' })).rejects.toThrow('nope');
    expect(useCrewStore.getState().packingItems.map((i) => i.id)).toEqual(['a']);
  });
});

describe('createMeetingPoint in flight', () => {
  it('sorts the placeholder by type, then meet time, like the server list', async () => {
    useCrewStore.setState({
      meetingPoints: [
        point('emergency-1', 'emergency'),
        point('during-early', 'during', '2026-07-01T18:00:00Z'),
        point('during-late', 'during', '2026-07-01T22:00:00Z'),
        point('during-untimed', 'during'),
        point('post', 'post-show'),
      ],
    });
    const post = deferred<{ meetingPoint: CrewMeetingPoint }>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    const created = useCrewStore
      .getState()
      .createMeetingPoint('crew-1', { label: 'New', location: 'Gate', type: 'during', meetAt: '2026-07-01T20:00:00Z' });
    const at = useCrewStore.getState().meetingPoints.findIndex((p) => isInFlight(p));
    expect(at).toBe(2);
    post.resolve({ meetingPoint: point('mp-real', 'during', '2026-07-01T20:00:00Z') });
    await created;
    expect(useCrewStore.getState().meetingPoints.map((p) => p.id)).toEqual([
      'emergency-1',
      'during-early',
      'mp-real',
      'during-late',
      'during-untimed',
      'post',
    ]);
  });

  it('removes the row when the POST fails', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
    await expect(
      useCrewStore.getState().createMeetingPoint('crew-1', { label: 'New', location: 'Gate', type: 'during' }),
    ).rejects.toThrow('nope');
    expect(useCrewStore.getState().meetingPoints).toEqual([]);
  });
});

describe('addExpense in flight', () => {
  const request = { description: 'Beer', amount: 12, splitWith: ['me'], category: 'drinks' };

  it('shows the expense before the POST answers and never reloads the list', async () => {
    const post = deferred<unknown>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    vi.mocked(api.get).mockResolvedValue({ balances: [], settlements: [] });
    const added = useCrewStore.getState().addExpense('crew-1', request);
    const [placeholder] = useCrewStore.getState().expenses;
    expect(isInFlight(placeholder)).toBe(true);
    expect(placeholder!.paid_by).toBe('me');

    post.resolve({ ...placeholder, id: 'exp-real', _inFlight: undefined });
    await expect(added).resolves.toBe('sent');
    const [settled] = useCrewStore.getState().expenses;
    expect(settled!.id).toBe('exp-real');
    expect(isInFlight(settled)).toBe(false);
    expect(rowKey(settled!)).toBe(rowKey(placeholder!));
    expect(api.get).not.toHaveBeenCalledWith('/crews/crew-1/expenses');
  });

  it('removes the row when the POST fails', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('nope'));
    await expect(useCrewStore.getState().addExpense('crew-1', request)).rejects.toThrow('nope');
    expect(useCrewStore.getState().expenses).toEqual([]);
  });

  it('keeps the row through a list reload that lands while the POST is open', async () => {
    const post = deferred<unknown>();
    vi.mocked(api.post).mockReturnValueOnce(post.promise as never);
    const added = useCrewStore.getState().addExpense('crew-1', request);
    vi.mocked(api.get).mockResolvedValueOnce([]).mockResolvedValueOnce({ balances: [], settlements: [] });
    await useCrewStore.getState().loadExpenses('crew-1');
    expect(useCrewStore.getState().expenses.map((e) => isInFlight(e))).toEqual([true]);
    vi.mocked(api.get).mockResolvedValue({ balances: [], settlements: [] });
    post.resolve({ id: 'exp-real', crew_id: 'crew-1', paid_by: 'me', description: 'Beer', amount: 12, split_with: ['me'], category: 'drinks', planned: false, created_at: 'x' });
    await added;
    expect(useCrewStore.getState().expenses.map((e) => e.id)).toEqual(['exp-real']);
  });
});
