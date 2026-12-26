import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryObserver } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { createTestQueryClient } from '../test-utils';
import type { Socket } from 'socket.io-client';
import { useCrewRealtime } from '@festie/shared/hooks/useCrewRealtime';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { LocationPeerStoppedReason } from '@festie/shared/types/socket-events';
import { selectCrewFaces, selectCrewWhereabouts } from '@festie/shared/utils';
import { api } from '@festie/shared';
import { buildCrewQuerySink } from './useCrewQuerySink';
import { updatePendingCount } from './useOfflineQueue';
import { dismissFailed } from '@festie/shared/services/offlineQueue';
import { guardCrewRows, insertInFlightRow, meetingPointsQuery, settleInFlightRow, showWaitingRows } from '../lib/queryPersist';
import { pollsQueryOptions } from './useCrewAttention';

/**
 * These tests exercise the WEB crew-realtime wiring end to end:
 * the real shared `useCrewRealtime` event router + our `buildCrewQuerySink`,
 * driven by a fake socket. We assert that snake_case crew:* payloads scoped to
 * the active crew invalidate the matching TanStack Query keys (and that home
 * base applies to the crewStore instead of a query invalidation).
 */

const ACTIVE_CREW = 'crew-active-123';

// The sink fetches polls and meeting points through the query client; keep tests off the network.
beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue([]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

// A minimal socket double: records handlers registered via `.on`, lets the test
// emit events, and reports `connected` so the join:crew lifecycle is exercised.
function makeFakeSocket() {
  const handlers: Record<string, (data: unknown) => void> = {};
  const emit = vi.fn();
  const socket = {
    connected: true,
    on: (event: string, fn: (data: unknown) => void) => {
      handlers[event] = fn;
    },
    off: (event: string) => {
      delete handlers[event];
    },
    emit,
  } as unknown as Socket;
  const fire = (event: string, data: unknown) => handlers[event]?.(data);
  return { socket, fire, emit, handlers };
}

function setActiveCrew(id: string | null) {
  useCrewStore.setState({
    activeCrew: id ? ({ id } as never) : null,
  });
}

describe('web crew-realtime query sink', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setActiveCrew(ACTIVE_CREW);
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    setActiveCrew(null);
  });

  function renderWired(queryClient: QueryClient, fakeSocket: ReturnType<typeof makeFakeSocket>) {
    const sink = buildCrewQuerySink(queryClient);
    return renderHook(() =>
      useCrewRealtime({
        socket: fakeSocket.socket,
        getActiveCrewId: () => useCrewStore.getState().activeCrew?.id ?? null,
        sink,
        joinRoom: true,
      }),
    );
  }

  it('invalidates ["meeting-points", crewId] on crew:meeting-point-created (snake_case crew_id)', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fakeSocket = makeFakeSocket();
    renderWired(queryClient, fakeSocket);

    // Raw DB row shape: crew_id (snake_case) === the active crew.
    fakeSocket.fire('crew:meeting-point-created', {
      id: 'mp-1',
      crew_id: ACTIVE_CREW,
      created_by: 'u1',
      label: 'Main gate',
      location: 'North entrance',
      type: 'during',
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['meeting-points', ACTIVE_CREW] });
  });

  it('invalidates ["polls", crewId] on crew:poll-voted', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fakeSocket = makeFakeSocket();
    renderWired(queryClient, fakeSocket);

    // poll-voted payload carries pollId, not crewId — the router scopes it to
    // the active crew, and the sink invalidates ['polls', <activeCrewId>].
    fakeSocket.fire('crew:poll-voted', { pollId: 'poll-9', userId: 'u2', optionIndex: 1 });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['polls', ACTIVE_CREW] });
  });

  it('invalidates expenses + expense-balances on crew:expense-added (after debounce)', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fakeSocket = makeFakeSocket();
    renderWired(queryClient, fakeSocket);

    fakeSocket.fire('crew:expense-added', { _v: 1, crewId: ACTIVE_CREW, expense: { id: 'e1' } });
    // Expense events are debounced (300ms) inside the shared hook.
    vi.advanceTimersByTime(300);

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expenses', ACTIVE_CREW] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expense-balances', ACTIVE_CREW] });
  });

  it('invalidates ["crew-activity", crewId] on crew:activity (after debounce)', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fakeSocket = makeFakeSocket();
    renderWired(queryClient, fakeSocket);

    fakeSocket.fire('crew:activity', { _v: 1, crewId: ACTIVE_CREW, item: { id: 'a1', type: 'poll-created' } });
    // Activity events are debounced (300ms) inside the shared hook.
    vi.advanceTimersByTime(300);

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['crew-activity', ACTIVE_CREW] });
  });

  it('ignores events scoped to a different crew', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fakeSocket = makeFakeSocket();
    renderWired(queryClient, fakeSocket);

    fakeSocket.fire('crew:meeting-point-created', { id: 'mp-x', crew_id: 'some-other-crew' });

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('routes crew:home-base-updated to crewStore.applyHomeBaseUpdate (not a query invalidation)', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fakeSocket = makeFakeSocket();
    renderWired(queryClient, fakeSocket);

    fakeSocket.fire('crew:home-base-updated', {
      crewId: ACTIVE_CREW,
      location: 'Camp 42',
      time: '2026-06-02T18:00:00.000Z',
    });

    const crew = useCrewStore.getState().activeCrew as unknown as {
      homeBaseLocation: string | null;
      homeBaseTime: string | null;
    };
    expect(crew.homeBaseLocation).toBe('Camp 42');
    expect(crew.homeBaseTime).toBe('2026-06-02T18:00:00.000Z');
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('buildCrewQuerySink (direct mapping)', () => {
  let queryClient: QueryClient;
  let invalidate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    queryClient = createTestQueryClient();
    invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  });

  it('maps each sink method to the expected query key(s)', () => {
    const sink = buildCrewQuerySink(queryClient);
    const crewId = 'c1';

    sink.onMeetingPointUpsert(crewId, {} as never);
    sink.onMeetingPointRemoved(crewId, 'mp1');
    sink.onPollCreated(crewId, { pollId: 'p', question: 'q', options: [], createdBy: 'u' });
    sink.onPollVoted(crewId, 'p', 'u', [0]);
    sink.onPollClosed(crewId, 'p');
    sink.onExpensesChanged(crewId);
    sink.onActivityLogged(crewId);
    sink.onPackingChanged(crewId);
    sink.onRidesChanged(crewId);

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['meeting-points', crewId] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['polls', crewId] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expenses', crewId] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['expense-balances', crewId] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['settlement-plan', crewId] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['crew-activity', crewId] });
    expect(invalidate).toHaveBeenCalledTimes(9);
  });

  it('fills the crewStore from the query result with one request per event', async () => {
    const get = vi.mocked(api.get).mockImplementation(async (url: string) =>
      url.endsWith('/polls')
        ? { polls: [{ id: 'p1', votes: [{ user_id: 'u1', option: 0 }, { user_id: null, option: 1 }] }] }
        : { meetingPoints: [{ id: 'mp1' }] },
    );
    // Active observers are what make invalidateQueries refetch, so mount both first.
    const observers = [
      new QueryObserver(queryClient, pollsQueryOptions('c1')),
      new QueryObserver(queryClient, meetingPointsQuery('c1')),
    ];
    const unsubscribe = observers.map((o) => o.subscribe(() => {}));
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(observers.every((o) => !o.getCurrentResult().isFetching)).toBe(true));
    get.mockClear();
    const sink = buildCrewQuerySink(queryClient);

    sink.onMeetingPointUpsert('c1', {} as never);
    sink.onPollVoted('c1', 'p', 'u', [0]);
    await vi.waitFor(() => expect(useCrewStore.getState().polls).toHaveLength(1));
    await vi.waitFor(() => expect(useCrewStore.getState().meetingPoints).toHaveLength(1));

    expect(useCrewStore.getState().polls[0]!.votes).toEqual([{ user_id: 'u1', option: 0 }]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith('/crews/c1/polls');
    expect(get).toHaveBeenCalledWith('/crews/c1/meeting-points');
    unsubscribe.forEach((u) => u());
    useCrewStore.setState({ polls: [], meetingPoints: [] });
  });

  describe('vote on a cached poll', () => {
    const key = ['polls', 'c1'];
    const votes = () => queryClient.getQueryData<{ votes: unknown[] }[]>(key)?.[0]?.votes;
    afterEach(() => useCrewStore.setState({ polls: [] }));

    it('patches the cache and the store with no request, and keeps the age of the list', () => {
      queryClient.setQueryData(key, [{ id: 'p1', votes: [{ option: 0, user_id: 'u1' }, { option: 0, user_id: 'u2' }] }], { updatedAt: 1000 });
      const sink = buildCrewQuerySink(queryClient);

      for (let i = 0; i < 7; i++) sink.onPollVoted('c1', 'p1', 'u2', [1, 2]);

      const expected = [{ option: 0, user_id: 'u1' }, { option: 1, user_id: 'u2' }, { option: 2, user_id: 'u2' }];
      expect(votes()).toEqual(expected);
      expect(useCrewStore.getState().polls[0]!.votes).toEqual(expected);
      expect(queryClient.getQueryState(key)?.dataUpdatedAt).toBe(1000);
      expect(api.get).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
    });

    it('reloads while a polls fetch is in flight, whose older answer would drop the vote', async () => {
      queryClient.setQueryData(key, [{ id: 'p1', votes: [] }]);
      const answers: ((polls: unknown[]) => void)[] = [];
      vi.mocked(api.get).mockImplementation((() => new Promise((resolve) => answers.push(resolve))) as never);
      const older = queryClient.fetchQuery({ ...pollsQueryOptions('c1'), staleTime: 0 }).catch(() => undefined);
      const unsubscribe = new QueryObserver(queryClient, pollsQueryOptions('c1')).subscribe(() => {});

      buildCrewQuerySink(queryClient).onPollVoted('c1', 'p1', 'u2', [1]);
      await vi.waitFor(() => expect(answers).toHaveLength(2));
      answers[1]!([{ id: 'p1', votes: [{ option: 1, user_id: 'u2' }] }]);
      answers[0]!([{ id: 'p1', votes: [] }]);
      await older;

      await vi.waitFor(() => expect(votes()).toEqual([{ option: 1, user_id: 'u2' }]));
      unsubscribe();
    });

    it('reloads a list that is already marked stale, so the patch cannot pass it off as fresh', () => {
      queryClient.setQueryData(key, [{ id: 'p1', votes: [] }]);
      void queryClient.invalidateQueries({ queryKey: key });
      buildCrewQuerySink(queryClient).onPollVoted('c1', 'p1', 'u2', [1]);
      expect(api.get).toHaveBeenCalledWith('/crews/c1/polls');
    });
  });

  it('does not warn when a newer event cancels the in-flight reload', async () => {
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sink = buildCrewQuerySink(queryClient);
    sink.onPollClosed('c1', 'p');
    sink.onMeetingPointUpsert('c1', { id: 'mp' } as never);
    await queryClient.cancelQueries();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('warns and keeps the store when the fetch fails', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    useCrewStore.setState({ polls: [{ id: 'keep' } as never] });
    buildCrewQuerySink(queryClient).onPollClosed('c1', 'p');
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(useCrewStore.getState().polls).toHaveLength(1);
    warn.mockRestore();
    useCrewStore.setState({ polls: [] });
  });
});

describe('a friend who shares and goes silent', () => {
  const serverAt = '2026-06-06T12:00:00.000Z';
  const nowMs = Date.parse(serverAt) + 3 * 60_000;
  const captionAfter = (reason: LocationPeerStoppedReason) => {
    setActiveCrew(ACTIVE_CREW);
    useLiveLocationStore.getState().reset();
    const fake = makeFakeSocket();
    const sink = buildCrewQuerySink(createTestQueryClient());
    const { unmount } = renderHook(() => useCrewRealtime({ socket: fake.socket, getActiveCrewId: () => ACTIVE_CREW, sink }));
    fake.fire('location:peer-update', { _v: 1, crewId: ACTIVE_CREW, userId: 'ana', username: 'ana', lat: 1, lng: 2, capturedAt: serverAt, serverAt });
    fake.fire('location:peer-stopped', { _v: 1, crewId: ACTIVE_CREW, userId: 'ana', reason });
    unmount();
    const { peers, lostContact } = useLiveLocationStore.getState();
    expect(peers).toEqual({});
    const whereabouts = selectCrewWhereabouts({
      members: [{ userId: 'ana', username: 'ana' } as never], statuses: [], peers, lostContact, sos: [], meetingPoints: [], nowMs,
    });
    return selectCrewFaces({ whereabouts, peers, stages: [], viewer: { coord: null, at: null }, nowMs })[0]!.caption;
  };

  it('is told from one who stopped or signed out', () => {
    expect(captionAfter('lost')).toBe('Seen 3 min ago');
    expect(captionAfter('stop')).toBe('No signal yet');
    expect(captionAfter('disconnect')).toBe('No signal yet');
  });
});

describe('buildCrewQuerySink packing and rides', () => {
  const { loadPacking: realLoadPacking, loadRides: realLoadRides } = useCrewStore.getState();
  afterEach(() => {
    useCrewStore.setState({ activeCrew: null, loadPacking: realLoadPacking, loadRides: realLoadRides });
  });

  it('reloads the store lists for the active crew only', () => {
    const loadPacking = vi.fn().mockResolvedValue(undefined);
    const loadRides = vi.fn().mockResolvedValue(undefined);
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never, loadPacking, loadRides });
    const sink = buildCrewQuerySink(createTestQueryClient());

    sink.onPackingChanged('c1');
    sink.onRidesChanged('c1');
    expect(loadPacking).toHaveBeenCalledWith('c1');
    expect(loadRides).toHaveBeenCalledWith('c1');

    sink.onPackingChanged('other');
    sink.onRidesChanged('other');
    expect(loadPacking).toHaveBeenCalledTimes(1);
    expect(loadRides).toHaveBeenCalledTimes(1);
  });
});

describe('the lists after the server refused a change', () => {
  type Row = { id: string; _optimistic?: boolean };
  const seat = 'POST:/crews/c1/rides/r1/seat:1';
  const refused = (clientId: string) => ({ clientId, label: 'x', method: 'POST', url: '/x', error: 'x', at: 1 });
  const rows: Record<string, unknown[]> = {
    expenses: [{ id: 'theirs' }],
    polls: [{ id: 'theirs' }],
    'meeting-points': [{ id: 'theirs', type: 'emergency' }],
    rides: [{ id: 'r1', passenger_ids: ['ben'] }],
  };
  const ids = (qc: QueryClient, key: string) => qc.getQueryData<Row[]>([key, 'c1'])!.map((r) => r.id);
  let stop: (() => void)[];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(api.get).mockImplementation(async (path: string) => rows[path.split('/').pop()!] ?? []);
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never, rideOffers: [{ id: 'r1', passenger_ids: ['me'] }] as never });
    stop = [];
  });
  afterEach(() => {
    stop.forEach((off) => off());
    useUIStore.setState({ failedSync: [], pendingSync: 0 });
    useCrewStore.setState({ activeCrew: null, rideOffers: [] });
    vi.useRealTimers();
  });

  const observe = (qc: QueryClient, key: string) =>
    stop.push(new QueryObserver(qc, { queryKey: [key, 'c1'], queryFn: () => api.get(`/crews/c1/${key}`), staleTime: 60_000 }).subscribe(() => {}));
  const listen = (qc: QueryClient) =>
    renderHook(() => useCrewRealtime({ socket: makeFakeSocket().socket, getActiveCrewId: () => 'c1', sink: buildCrewQuerySink(qc) }));

  it.each(['expenses', 'polls', 'meeting-points'] as const)('keeps the refused row of %s until it is dismissed, and corrects a refused seat', async (key) => {
    const mine = `POST:/crews/c1/${key}:1`;
    const qc = createTestQueryClient();
    qc.setQueryData([key, 'c1'], rows[key]);
    const placeholder = insertInFlightRow<Row>(qc, key, 'c1', (id) => ({ id }));
    settleInFlightRow<Row>(qc, key, 'c1', placeholder.id, { id: mine, _optimistic: true });
    observe(qc, key);
    listen(qc);
    const shown = ids(qc, key);
    expect(shown).toHaveLength(2);

    useUIStore.setState({ failedSync: [refused(mine), refused(seat)] });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(api.get).toHaveBeenCalledWith(`/crews/c1/${key}`);
    expect(ids(qc, key)).toEqual(shown);
    expect(useCrewStore.getState().rideOffers[0]!.passenger_ids).toEqual(['ben']);

    // Every later read too, not only the first one.
    await qc.invalidateQueries({ queryKey: [key, 'c1'] });
    expect(ids(qc, key)).toEqual(shown);

    vi.useRealTimers();
    await dismissFailed(mine);
    expect(ids(qc, key)).toEqual(['theirs']);
  });

  it('drops the row when Try again sent it', async () => {
    const mine = 'POST:/crews/c1/expenses:1';
    const qc = createTestQueryClient();
    qc.setQueryData(['expenses', 'c1'], [{ id: mine, _optimistic: true }, { id: 'theirs' }]);
    guardCrewRows(qc);
    observe(qc, 'expenses');
    useUIStore.setState({ failedSync: [refused(mine)] });
    await qc.invalidateQueries({ queryKey: ['expenses', 'c1'] });
    expect(ids(qc, 'expenses')).toEqual([mine, 'theirs']);
    useUIStore.setState({ failedSync: [] });
    await qc.invalidateQueries({ queryKey: ['expenses', 'c1'] });
    expect(ids(qc, 'expenses')).toEqual(['theirs']);
  });

  it('keeps it after a reload, when the saved list is already being read before the crew page is there', async () => {
    const mine = 'POST:/crews/c1/polls:1';
    const qc = createTestQueryClient();
    qc.setQueryData(['polls', 'c1'], [{ id: mine, _optimistic: true }]);
    useUIStore.setState({ failedSync: [refused(mine)] });
    observe(qc, 'polls');
    const read = qc.invalidateQueries({ queryKey: ['polls', 'c1'] });
    guardCrewRows(qc);
    await read;
    expect(ids(qc, 'polls')).toEqual([mine, 'theirs']);
  });

  it('leaves a list that is due for a read due when it takes a dismissed row out', async () => {
    const mine = 'POST:/crews/c1/polls:1';
    const qc = createTestQueryClient();
    guardCrewRows(qc);
    qc.setQueryData(['polls', 'c1'], [{ id: mine, _optimistic: true }]);
    await qc.invalidateQueries({ queryKey: ['polls', 'c1'] });
    vi.useRealTimers();
    await dismissFailed(mine);
    expect(ids(qc, 'polls')).toEqual([]);
    expect(qc.getQueryState(['polls', 'c1'])!.dataUpdatedAt).toBe(0);
  });
});

describe('the creates that wait in the queue, after a reload that lost their rows', () => {
  type Row = { id: string; _optimistic?: boolean };
  const LS_KEY = 'festie-offline-queue';
  const bodies = {
    expenses: { description: 'Fuel', amount: 33.25, splitWith: ['me', 'ben'], category: 'transport', paidBy: 'ben' },
    polls: { question: 'Where?', options: ['A', 'B'], multiAnswer: true },
    'meeting-points': { label: 'Gate', location: 'North', type: 'during' },
  };
  type Kind = keyof typeof bodies;
  const mine = (kind: Kind) => `POST:/crews/c1/${kind}:1`;
  const wait = (kind: Kind, extra: object = {}) =>
    localStorage.setItem(LS_KEY, JSON.stringify([
      { clientId: mine(kind), type: 'api', url: `/crews/c1/${kind}`, method: 'POST', body: bodies[kind], status: 'pending', retries: 0, createdAt: 1_800_000_000_000, ...extra },
    ]));
  const rowsOf = (qc: QueryClient, kind: Kind) => qc.getQueryData<Row[]>([kind, 'c1']);
  const kinds = Object.keys(bodies) as Kind[];

  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'me' } as never });
    useCrewStore.setState({ crewMembers: [{ userId: 'ben', name: 'Ben' }] as never, meetingPoints: [] });
  });
  afterEach(async () => {
    localStorage.removeItem(LS_KEY);
    await updatePendingCount();
    useAuthStore.setState({ user: null });
    useCrewStore.setState({ crewMembers: [], meetingPoints: [] });
  });

  it.each(kinds)('shows the row of %s once, also after a read, until it is sent', async (kind) => {
    wait(kind);
    const qc = createTestQueryClient();
    qc.setQueryData([kind, 'c1'], [{ id: 'theirs' }]);
    guardCrewRows(qc);
    await showWaitingRows(qc);
    await showWaitingRows(qc);
    const ids = () => rowsOf(qc, kind)!.map((r) => r.id).sort();
    expect(ids()).toEqual([mine(kind), 'theirs']);
    // The list stays due for a read, because nothing was read.
    expect(qc.getQueryState([kind, 'c1'])!.dataUpdatedAt).toBe(0);
    qc.setQueryData([kind, 'c1'], [{ id: 'theirs' }]);
    expect(ids()).toEqual([mine(kind), 'theirs']);
    localStorage.removeItem(LS_KEY);
    await updatePendingCount();
    qc.setQueryData([kind, 'c1'], [{ id: 'real' }, { id: 'theirs' }]);
    expect(ids()).toEqual(['real', 'theirs']);
  });

  it('builds the row of an expense from what was typed, with the name of the payer and the time of the tap', async () => {
    wait('expenses');
    const qc = createTestQueryClient();
    await showWaitingRows(qc);
    expect(rowsOf(qc, 'expenses')).toEqual([
      expect.objectContaining({ id: mine('expenses'), description: 'Fuel', amount: 33.25, paid_by: 'ben', paid_by_name: 'Ben', created_by: 'me', split_with: ['me', 'ben'], created_at: new Date(1_800_000_000_000).toISOString(), _optimistic: true }),
    ]);
  });

  it('builds an uneven split with its shares, and a budget row as a plan', async () => {
    const body = { ...bodies.expenses, planned: true, shares: [{ userId: 'me', cents: 1000 }, { userId: 'ben', cents: 2325 }] };
    wait('expenses', { body });
    const qc = createTestQueryClient();
    await showWaitingRows(qc);
    expect(rowsOf(qc, 'expenses')).toEqual([expect.objectContaining({ split_amounts: { me: 1000, ben: 2325 }, planned: true })]);
  });

  describe('whose answer was lost', () => {
    const sentAt = 1_800_000_000_000;
    const saved: Record<Kind, object> = {
      expenses: { description: 'Fuel', amount: '33.25', split_with: ['me', 'ben'], split_amounts: null, category: 'transport', paid_by: 'ben', planned: false },
      polls: { question: 'Where?', options: ['A', 'B'], multi_answer: true, closes_at: null, set_refs: null, votes: [], closed: false },
      'meeting-points': { label: 'Gate', location: 'North', type: 'during', meet_at: null, stage_reference: null, latitude: null, longitude: null, recurs_daily: false },
    };
    const lost = (kind: Kind, n: number) => ({ clientId: `${mine(kind)}-lost${n}x`, maybeSent: true, sentAt });
    const real = (kind: Kind, id: string) => ({ id, created_by: 'me', created_at: new Date(sentAt + 1000).toISOString(), ...saved[kind] });

    it.each(kinds)('gives way to the row of %s that the server has: at a read, after a reload, and after it is removed', async (kind) => {
      wait(kind, lost(kind, 1));
      const qc = createTestQueryClient();
      qc.setQueryData([kind, 'c1'], []);
      guardCrewRows(qc);
      await showWaitingRows(qc);
      expect(rowsOf(qc, kind)).toHaveLength(1);
      qc.setQueryData([kind, 'c1'], [real(kind, `real-${kind}`)]);
      const ids = () => rowsOf(qc, kind)!.map((r) => r.id);
      expect(ids()).toEqual([`real-${kind}`]);
      qc.setQueryData([kind, 'c1'], []);
      await showWaitingRows(qc);
      expect(ids()).toEqual([]);
      // It stays in the queue: only the answer proves that the server has it.
      expect(JSON.parse(localStorage.getItem(LS_KEY)!)).toHaveLength(1);
    });

    it.each(kinds)('adds no second row of %s when the saved list has it', async (kind) => {
      wait(kind, lost(kind, 2));
      const qc = createTestQueryClient();
      qc.setQueryData([kind, 'c1'], [real(kind, `saved-${kind}`)]);
      await showWaitingRows(qc);
      expect(rowsOf(qc, kind)!.map((r) => r.id)).toEqual([`saved-${kind}`]);
    });

    it('makes the money tab compare its payments again', async () => {
      const id = `${mine('expenses')}-settle`;
      const payment = { id, crew_id: 'c1', amount: 20, category: 'settlement', split_with: ['ben'], paid_by: 'me', _optimistic: true };
      useCrewStore.setState({ unsentPayments: [payment] as never });
      wait('expenses', { ...lost('expenses', 3), clientId: id, url: '/crews/c1/expenses/settle' });
      const qc = createTestQueryClient();
      const before = useCrewStore.getState().unsentPayments;
      const read = (amount: string) => qc.setQueryData(['expenses', 'c1'], [{ ...real('expenses', `paid-${amount}`), ...payment, id: `paid-${amount}`, amount, _optimistic: undefined }]);
      try {
        read('21.00');
        await showWaitingRows(qc);
        expect(useCrewStore.getState().unsentPayments).toBe(before);
        read('20.00');
        await showWaitingRows(qc);
        expect(useCrewStore.getState().unsentPayments).not.toBe(before);
      } finally {
        useCrewStore.setState({ unsentPayments: [] });
      }
    });
  });

  it('keeps the downloaded meeting points beside the waiting one', async () => {
    useCrewStore.setState({ meetingPoints: [{ id: 'saved', crew_id: 'c1', type: 'emergency' }] as never });
    wait('meeting-points');
    const qc = createTestQueryClient();
    await showWaitingRows(qc);
    expect(rowsOf(qc, 'meeting-points')!.map((r) => r.id)).toEqual(['saved', mine('meeting-points')]);
  });

  it('adds no row for an edit, a vote or a payment, because their addresses are longer', async () => {
    const qc = createTestQueryClient();
    for (const extra of [{ method: 'PUT', url: '/crews/c1/expenses/e1' }, { url: '/crews/c1/polls/p1/vote' }, { url: '/crews/c1/expenses/settle' }]) {
      wait('expenses', extra);
      await showWaitingRows(qc);
    }
    expect(qc.getQueryCache().getAll()).toEqual([]);
  });
});

describe('buildCrewQuerySink crew days', () => {
  afterEach(() => {
    useCrewStore.setState({ activeCrew: null, crewDays: [] });
  });

  it('applies a days event to the crew store', () => {
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never, crewDays: [] });
    const days = [{ userId: 'u2', dayIndex: 0, answer: 'no' as const }];
    buildCrewQuerySink(createTestQueryClient()).onDaysUpdated('c1', { crewId: 'c1', userId: 'u2', days });
    expect(useCrewStore.getState().crewDays).toEqual(days);
  });
});

describe('buildCrewQuerySink reconnect resync', () => {
  const real = useCrewStore.getState();
  const loaders = () => ({
    loadPacking: vi.fn().mockResolvedValue(undefined),
    loadRides: vi.fn().mockResolvedValue(undefined),
    loadStatuses: vi.fn().mockResolvedValue(undefined),
  });
  afterEach(() => {
    useUIStore.setState({ pendingSync: 0 });
    useCrewStore.setState({
      activeCrew: null,
      loadPacking: real.loadPacking,
      loadRides: real.loadRides,
      loadStatuses: real.loadStatuses,
    });
  });

  it('invalidates every crew list key and reloads packing and rides', () => {
    const l = loaders();
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never, ...l });
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    buildCrewQuerySink(queryClient).onReconnectResync?.('c1');

    for (const key of ['meeting-points', 'polls', 'expenses', 'expense-balances', 'settlement-plan', 'crew-activity']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key, 'c1'] });
    }
    expect(invalidate).toHaveBeenCalledTimes(6);
    expect(l.loadPacking).toHaveBeenCalledWith('c1');
    expect(l.loadRides).toHaveBeenCalledWith('c1');
    expect(l.loadStatuses).toHaveBeenCalledWith('c1');
  });

  it('does nothing while offline writes are still queued', () => {
    const l = loaders();
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never, ...l });
    useUIStore.setState({ pendingSync: 2 });
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    buildCrewQuerySink(queryClient).onReconnectResync?.('c1');

    expect(invalidate).not.toHaveBeenCalled();
    expect(l.loadPacking).not.toHaveBeenCalled();
    expect(l.loadRides).not.toHaveBeenCalled();
    expect(l.loadStatuses).not.toHaveBeenCalled();
  });
});
