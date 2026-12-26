/**
 * OFFLINE PHASE 2 — optimistic rendering of offline-CREATED crew entities +
 * temp-id → real-id reconciliation.
 *
 * Unlike crewStore.test.ts (which mocks the api layer), this suite exercises
 * the REAL api.ts + offlineQueue.ts + crewStore.ts together against a mocked
 * `fetch` and the jsdom localStorage-backed queue, so the full offline→online
 * round-trip (optimistic insert → queue → drain → reconcile) is proven.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useCrewStore } from './crewStore';
import { dismissFailed, drainQueue, retryFailed, setWaiting, type QueuedMutation } from '../services/offlineQueue';
import { createStoreSink } from '../realtime/crewRealtimeSink';
import { useUIStore } from '../stores/uiStore';
import { useAuthStore } from './authStore';
import { getStorage } from '../platform/storage';
import { expenseShareLine } from '../utils/expenseSplit';
import { isPending, QUEUED_WRITE_MESSAGE, rowSyncState, writeOutcomeMessage } from '../utils/crewWrites';
import { isPaymentWaiting, spendingExpenses } from '../utils/money';
import { splitMeetingPoints } from '../utils/meetingPoints';
import type {
  CrewMeetingPoint,
  UpdateCrewMeetingPointRequest,
  UpdateCrewMemberStatusRequest,
  UpdateCrewRideOfferRequest,
} from '../types';

const QUEUE_KEY = 'festie-offline-queue';

function readQueue(): QueuedMutation[] {
  const raw = getStorage().getItem(QUEUE_KEY) as string | null;
  return raw ? JSON.parse(raw) : [];
}

function resetStore() {
  useCrewStore.setState({
    crews: [],
    activeCrew: null,
    crewMembers: [],
    crewOverlap: {},
    polls: [],
    meetingPoints: [],
    crewDays: [],
    expenses: [],
    unsentPayments: [],
    expenseBalances: [],
    packingItems: [],
    rideOffers: [],
    activity: [],
    crewLoading: false,
    error: null,
    _cachedAt: null,
    _cachedCrewId: null,
  });
}

/** A fetch Response stub returning the data envelope api.ts unwraps. */
const envelope = (data: unknown) =>
  ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ data, error: null }),
  }) as unknown as Response;

describe('crewStore offline optimistic create + reconciliation (Phase 2)', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetStore();
    getStorage().removeItem(QUEUE_KEY);
    vi.clearAllMocks();
    useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
    useAuthStore.setState({ user: null });
    // Native queue path (no web bridge) so offlineQueue handles enqueue/drain.
    Object.defineProperty(navigator, 'onLine', { writable: true, value: true });
    fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ── Optimistic insert renders immediately offline ────────────────────────
  describe('optimistic insert (offline)', () => {
    it('createPoll inserts an optimistic poll without fetching', async () => {
      useUIStore.setState({ offlineMode: true });
      const poll = await useCrewStore.getState().createPoll('crew-1', {
        question: 'Where to meet?',
        options: ['Gate A', 'Gate B'],
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(poll._optimistic).toBe(true);
      expect(poll.question).toBe('Where to meet?');
      expect(poll.id.startsWith('POST:/crews/crew-1/polls:')).toBe(true);

      const polls = useCrewStore.getState().polls;
      expect(polls).toHaveLength(1);
      expect(polls[0]!._optimistic).toBe(true);
      expect(polls[0]!.id).toBe(poll.id);

      // The write is durably queued for replay.
      const q = readQueue();
      expect(q).toHaveLength(1);
      expect(q[0]!.method).toBe('POST');
      expect(q[0]!.url).toBe('/crews/crew-1/polls');
      expect(q[0]!.clientId).toBe(poll.id);
    });

    it('createMeetingPoint inserts an optimistic meeting point offline', async () => {
      useUIStore.setState({ offlineMode: true });
      const mp = await useCrewStore.getState().createMeetingPoint('crew-1', {
        label: 'Main gate',
        location: 'North',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mp._optimistic).toBe(true);
      expect(mp.label).toBe('Main gate');
      // The server's default type; '' keeps creator-only controls off the queued row.
      expect(mp).toMatchObject({ type: 'during', created_by: '' });
      const list = useCrewStore.getState().meetingPoints;
      expect(list).toHaveLength(1);
      expect(list[0]!.id).toBe(mp.id);
    });

    it('updateMeetingPoint MERGES the request body into the existing point offline (not undefined)', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({
        meetingPoints: [
          {
            id: 'mp-1',
            crew_id: 'crew-1',
            created_by: 'u1',
            label: 'Old gate',
            location: 'North',
            type: 'custom',
            meet_at: null,
            stage_reference: null,
            active: true,
            created_at: '2026-06-03T00:00:00Z',
          },
        ],
      });

      const result = await useCrewStore.getState().updateMeetingPoint('crew-1', 'mp-1', {
        label: 'New gate',
        meetAt: '2026-06-03T20:00:00Z',
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      const list = useCrewStore.getState().meetingPoints;
      // Exactly one entity, and it's a real merged point — never undefined.
      expect(list).toHaveLength(1);
      expect(list[0]).toBeDefined();
      expect(list[0]!.label).toBe('New gate');
      // Field NOT in the request keeps its prior value (no clobber to undefined).
      expect(list[0]!.location).toBe('North');
      // camelCase request → snake_case stored field mapping.
      expect(list[0]!.meet_at).toBe('2026-06-03T20:00:00Z');
      // The returned value is the merged entity, not undefined.
      expect(result).toBeDefined();
      expect(result.label).toBe('New gate');
      expect(result.location).toBe('North');
    });

    it.each<[string, UpdateCrewMeetingPointRequest, string | null]>([
      ['a new time', { meetAt: '2026-06-03T17:00:00.000Z' }, '2026-06-03T17:30:00.000Z'],
      ['a daily repeat', { recursDaily: true }, null],
      ['no time', { meetAt: null }, null],
      ['a new name', { label: 'Gate B' }, '2026-06-03T13:30:00.000Z'],
    ])('updateMeetingPoint offline with %s expires the point when the server would', async (_n, edit, expiresAt) => {
      useUIStore.setState({ offlineMode: true });
      const point: CrewMeetingPoint = {
        id: 'mp-1',
        crew_id: 'crew-1',
        created_by: 'u1',
        label: 'Gate',
        location: 'North',
        type: 'during',
        meet_at: '2026-06-03T13:00:00.000Z',
        stage_reference: null,
        recurs_daily: false,
        expires_at: '2026-06-03T13:30:00.000Z',
        active: true,
        created_at: '2026-06-03T00:00:00Z',
      };
      useCrewStore.setState({ meetingPoints: [point] });

      await useCrewStore.getState().updateMeetingPoint('crew-1', 'mp-1', edit);

      const { meetingPoints } = useCrewStore.getState();
      expect(meetingPoints[0]!.expires_at).toBe(expiresAt);
      const { current } = splitMeetingPoints(meetingPoints, [], Date.parse('2026-06-03T13:31:00.000Z'));
      expect(current).toHaveLength('label' in edit ? 0 : 1);
    });

    it('addExpense optimistic row names the signed-in user as payer (QA-038)', async () => {
      useUIStore.setState({ offlineMode: true });
      useAuthStore.setState({ user: { id: 'u1', username: 'alice', createdAt: '', updatedAt: '' } });
      useCrewStore.setState({ crewMembers: [{ userId: 'u2', name: 'Bob' }] });

      await useCrewStore.getState().addExpense('crew-1', {
        description: 'Dinner',
        amount: 30,
        splitWith: ['u1', 'u2'],
        category: 'food',
      });

      const e = useCrewStore.getState().expenses[0]!;
      expect(e.paid_by).toBe('u1');
      expect(e.paid_by_name).toBe('alice');

      await useCrewStore.getState().addExpense('crew-1', {
        description: 'Taxi',
        amount: 10,
        splitWith: ['u1', 'u2'],
        category: 'travel',
        paidBy: 'u2',
        shares: [{ userId: 'u1', cents: 300 }, { userId: 'u2', cents: 700 }],
      });
      const taxi = useCrewStore.getState().expenses[0]!;
      expect([e.split_amounts, taxi.split_amounts]).toEqual([null, { u1: 300, u2: 700 }]);
      expect(taxi.paid_by).toBe('u2');
      expect(taxi.paid_by_name).toBe('Bob');
      expect(expenseShareLine(taxi, 'u1', ['u1', 'u2'])).not.toMatch(/Not counted/);
    });

    it('addExpense inserts an optimistic expense offline WITHOUT recomputing balances or refetching', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({ expenseBalances: [{ userId: 'u1', username: 'A', balance: 5 }] });

      await useCrewStore.getState().addExpense('crew-1', {
        description: 'Beer',
        amount: 12,
        splitWith: ['u1', 'u2'],
        category: 'drinks',
      });

      // No GET refetch fired (would have failed offline anyway).
      expect(fetchSpy).not.toHaveBeenCalled();
      const expenses = useCrewStore.getState().expenses;
      expect(expenses).toHaveLength(1);
      expect(expenses[0]!._optimistic).toBe(true);
      expect(expenses[0]!.description).toBe('Beer');
      expect(expenses[0]!.split_with).toEqual(['u1', 'u2']);
      // Balances are NOT optimistically faked — left as-is for the next sync.
      expect(useCrewStore.getState().expenseBalances).toEqual([{ userId: 'u1', username: 'A', balance: 5 }]);
    });
  });

  // ── Reconciliation: exactly ONE entity after replay (the no-dupe proof) ───
  describe('reconciliation on reconnect (no duplicate)', () => {
    it('replaces the optimistic poll with the real server poll — exactly one remains', async () => {
      useUIStore.setState({ offlineMode: true });
      const optimistic = await useCrewStore.getState().createPoll('crew-1', {
        question: 'Q?',
        options: ['a', 'b'],
      });
      expect(useCrewStore.getState().polls).toHaveLength(1);

      // Reconnect: the queued POST replays and the server returns the real poll.
      useUIStore.setState({ offlineMode: false });
      const realPoll = {
        id: 'real-poll-id',
        crew_id: 'crew-1',
        created_by: 'user-1',
        question: 'Q?',
        options: ['a', 'b'],
        votes: [],
        closes_at: null,
        closed: false,
        created_at: '2026-06-03T00:00:00Z',
      };
      fetchSpy.mockResolvedValue(envelope({ poll: realPoll }));

      await drainQueue();

      const polls = useCrewStore.getState().polls;
      // THE PROOF: exactly one poll, it's the REAL one, no lingering _optimistic.
      expect(polls).toHaveLength(1);
      expect(polls[0]!.id).toBe('real-poll-id');
      expect(polls[0]!._optimistic).toBe(false);
      expect(polls.some((p) => p.id === optimistic.id)).toBe(false);
      // Queue fully drained.
      expect(readQueue()).toHaveLength(0);
    });

    it('replaces the optimistic meeting point with the real server entity — exactly one remains', async () => {
      useUIStore.setState({ offlineMode: true });
      const optimistic = await useCrewStore.getState().createMeetingPoint('crew-1', {
        label: 'Gate',
        location: 'N',
      });
      useUIStore.setState({ offlineMode: false });
      const realMp = {
        id: 'real-mp-id',
        crew_id: 'crew-1',
        created_by: 'user-1',
        label: 'Gate',
        location: 'N',
        type: 'custom',
        meet_at: null,
        stage_reference: null,
        active: true,
        created_at: '2026-06-03T00:00:00Z',
      };
      fetchSpy.mockResolvedValue(envelope({ meetingPoint: realMp }));

      await drainQueue();

      const list = useCrewStore.getState().meetingPoints;
      expect(list).toHaveLength(1);
      expect(list[0]!.id).toBe('real-mp-id');
      expect(list[0]!._optimistic).toBe(false);
      expect(list.some((m) => m.id === optimistic.id)).toBe(false);
      expect(readQueue()).toHaveLength(0);
    });

    it('replaces the optimistic packing item with the real server item', async () => {
      useUIStore.setState({ offlineMode: true });
      await useCrewStore.getState().createPackingItem('crew-1', { label: 'Tent' });
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({ item: { id: 'real-item-id', crew_id: 'crew-1', label: 'Tent' } }));

      await drainQueue();

      expect(useCrewStore.getState().packingItems).toEqual([
        { id: 'real-item-id', crew_id: 'crew-1', label: 'Tent', _optimistic: false },
      ]);
      expect(readQueue()).toHaveLength(0);
    });

    it('replaces the optimistic ride offer with the real server offer', async () => {
      useUIStore.setState({ offlineMode: true });
      await useCrewStore.getState().createRideOffer('crew-1', { seats: 3 });
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({ offer: { id: 'real-offer-id', crew_id: 'crew-1', seats: 3 } }));

      await drainQueue();

      expect(useCrewStore.getState().rideOffers).toEqual([
        { id: 'real-offer-id', crew_id: 'crew-1', seats: 3, _optimistic: false },
      ]);
      expect(readQueue()).toHaveLength(0);
    });

    it('removes the optimistic expense on replay (balances reconcile on next sync)', async () => {
      useUIStore.setState({ offlineMode: true });
      await useCrewStore.getState().addExpense('crew-1', {
        description: 'Beer',
        amount: 12,
        splitWith: ['u1'],
        category: 'drinks',
      });
      expect(useCrewStore.getState().expenses).toHaveLength(1);

      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({ id: 'real-exp-id' }));

      await drainQueue();

      // Placeholder removed; no duplicate, no lingering _optimistic.
      const expenses = useCrewStore.getState().expenses;
      expect(expenses.some((e) => e._optimistic)).toBe(false);
      expect(expenses).toHaveLength(0);
      expect(readQueue()).toHaveLength(0);
    });

    it('does not double-insert if the real entity already arrived (e.g. via socket) before replay', async () => {
      useUIStore.setState({ offlineMode: true });
      const optimistic = await useCrewStore.getState().createPoll('crew-1', {
        question: 'Q?',
        options: ['a', 'b'],
      });
      // Simulate the realtime socket delivering the real poll first.
      const realPoll = {
        id: 'real-poll-id',
        crew_id: 'crew-1',
        created_by: 'user-1',
        question: 'Q?',
        options: ['a', 'b'],
        votes: [],
        closes_at: null,
        closed: false,
        created_at: '2026-06-03T00:00:00Z',
      };
      useCrewStore.setState((s) => ({ polls: [realPoll, ...s.polls] }));
      // Now state has [real, optimistic].
      expect(useCrewStore.getState().polls).toHaveLength(2);

      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({ poll: realPoll }));
      await drainQueue();

      const polls = useCrewStore.getState().polls;
      // Optimistic dropped; real kept once — no duplicate.
      expect(polls).toHaveLength(1);
      expect(polls[0]!.id).toBe('real-poll-id');
      expect(polls.some((p) => p.id === optimistic.id)).toBe(false);
    });
  });

  // ── Reload-dedup safety net ───────────────────────────────────────────────
  describe('reload-dedup: load* drops lingering _optimistic placeholders', () => {
    it('loadPolls discards an optimistic poll when the server list arrives', async () => {
      useCrewStore.setState({
        polls: [
          {
            id: 'POST:/crews/crew-1/polls:temp',
            crew_id: 'crew-1',
            created_by: '',
            question: 'temp',
            options: ['a'],
            votes: [],
            closes_at: null,
            closed: false,
            created_at: '2026-06-03T00:00:00Z',
            _optimistic: true,
          },
        ],
      });
      const serverPoll = {
        id: 'real-id',
        crew_id: 'crew-1',
        created_by: 'u1',
        question: 'real',
        options: ['a'],
        votes: [],
        closes_at: null,
        closed: false,
        created_at: '2026-06-03T00:00:00Z',
      };
      fetchSpy.mockResolvedValue(envelope({ polls: [serverPoll] }));

      await useCrewStore.getState().loadPolls('crew-1');

      const polls = useCrewStore.getState().polls;
      expect(polls).toHaveLength(1);
      expect(polls[0]!.id).toBe('real-id');
      expect(polls.some((p) => p._optimistic)).toBe(false);
    });

    it('loadMeetingPoints discards lingering optimistic placeholders', async () => {
      useCrewStore.setState({
        meetingPoints: [
          {
            id: 'temp',
            crew_id: 'crew-1',
            created_by: '',
            label: 't',
            location: 'l',
            type: 'custom',
            meet_at: null,
            stage_reference: null,
            active: true,
            created_at: '2026-06-03T00:00:00Z',
            _optimistic: true,
          },
        ],
      });
      fetchSpy.mockResolvedValue(envelope({ meetingPoints: [] }));
      await useCrewStore.getState().loadMeetingPoints('crew-1');
      expect(useCrewStore.getState().meetingPoints).toHaveLength(0);
    });

    it('loadExpenses discards lingering optimistic placeholders', async () => {
      useCrewStore.setState({
        expenses: [
          {
            id: 'temp',
            crew_id: 'crew-1',
            paid_by: '',
            paid_by_name: '',
            description: 't',
            amount: 1,
            split_with: ['u1'],
            category: 'x',
            created_at: '2026-06-03T00:00:00Z',
            _optimistic: true,
          },
        ],
      });
      // First GET = expenses list, second GET = balances.
      fetchSpy
        .mockResolvedValueOnce(envelope([]))
        .mockResolvedValueOnce(envelope([{ userId: 'u1', username: 'A', balance: 0 }]));
      await useCrewStore.getState().loadExpenses('crew-1');
      expect(useCrewStore.getState().expenses).toHaveLength(0);
    });
  });

  // ── The lists are read again after a refusal: the refused entry must survive that read ──
  describe('a refused create', () => {
    type ListKey = 'polls' | 'meetingPoints' | 'expenses' | 'packingItems' | 'rideOffers';
    const refusal = {
      ok: false,
      status: 400,
      headers: { get: () => null },
      json: async () => ({ data: null, error: { message: 'Splits must include only crew members' } }),
    } as unknown as Response;
    const theirs = (id: string, extra = {}) => ({ id, crew_id: 'crew-1', created_by: 'u2', created_at: '2026-06-03T00:00:00Z', ...extra });
    // What the server holds: one row of a crewmate in every list.
    const reads: [RegExp, unknown][] = [
      [/\/polls$/, { polls: [theirs('p', { votes: [], options: ['a'] })] }],
      [/\/meeting-points$/, { meetingPoints: [theirs('m', { type: 'post-event', meet_at: null })] }],
      [/\/settlement-plan$/, { balances: [], settlements: [] }],
      [/\/expenses$/, [theirs('e', { split_with: ['u2'] })]],
      [/\/packing$/, { items: [theirs('i', { claimed: true })] }],
      [/\/rides$/, { offers: [theirs('r1', { seats: 1, passenger_ids: ['u2'] })] }],
    ];
    const serve = (post: Response) =>
      fetchSpy.mockImplementation(async (url: unknown, init?: RequestInit) =>
        init?.method === 'POST' ? post : envelope(reads.find(([path]) => path.test(String(url)))?.[1] ?? []),
      );
    /** The read that useCrewRealtime asks for once the queue is empty after a refusal. */
    const resync = async () => {
      const before = fetchSpy.mock.calls.length;
      createStoreSink(useCrewStore).onReconnectResync!('crew-1');
      await vi.waitFor(() => expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(before + 7));
      await new Promise((r) => setTimeout(r, 0));
    };
    const list = (key: ListKey) => useCrewStore.getState()[key] as { id: string; _optimistic?: boolean }[];
    const states = (key: ListKey) =>
      list(key).map((row) => rowSyncState(row, useUIStore.getState().failedSync.map((f) => f.clientId)));
    const store = () => useCrewStore.getState();

    beforeEach(() => {
      useCrewStore.setState({ activeCrew: { id: 'crew-1' } as never });
      useUIStore.setState({ offlineMode: true });
    });

    it.each<[string, ListKey, () => Promise<unknown>, (string | null)[]]>([
      ['poll', 'polls', () => store().createPoll('crew-1', { question: 'q', options: ['a', 'b'] }), ['failed', null]],
      // The server list puts a during point before a post-event one, and an unclaimed item before a claimed one.
      ['meeting point', 'meetingPoints', () => store().createMeetingPoint('crew-1', { label: 'l', location: 'x', type: 'during' }), ['failed', null]],
      ['expense', 'expenses', () => store().addExpense('crew-1', { description: 'Gas', amount: 42.5, splitWith: ['u1', 'u3'], category: 'transport' }), ['failed', null]],
      ['packing item', 'packingItems', () => store().createPackingItem('crew-1', { label: 'Lamp' }), ['failed', null]],
      ['packing batch', 'packingItems', () => store().addPackingItems('crew-1', ['Tent', 'Cooler']), ['failed', 'failed', null]],
      ['ride', 'rideOffers', () => store().createRideOffer('crew-1', { driver: 'Vera', seats: 2 }), ['failed', null]],
    ])('%s keeps its row, its place and its marker through every read, until it is dismissed', async (_name, key, create, expected) => {
      await create();
      useUIStore.setState({ offlineMode: false });
      serve(refusal);
      await drainQueue();
      const [failed] = useUIStore.getState().failedSync;
      await resync();
      expect(states(key)).toEqual(expected);
      const ids = list(key).map((row) => row.id);
      await resync();
      expect(list(key).map((row) => row.id)).toEqual(ids);

      await dismissFailed(failed!.clientId);
      expect(states(key)).toEqual([null]);
    });

    it('keeps the refused expense while the same read corrects a refused seat', async () => {
      useCrewStore.setState({ rideOffers: [theirs('r1', { seats: 1, passenger_ids: [] }) as never] });
      await store().addExpense('crew-1', { description: 'Gas', amount: 42.5, splitWith: ['u1', 'u3'], category: 'transport' });
      await store().takeRideSeat('crew-1', 'r1', 'u1');
      useUIStore.setState({ offlineMode: false });
      serve(refusal);
      await drainQueue();
      expect(useUIStore.getState().failedSync).toHaveLength(2);
      await resync();
      expect(store().expenses.map((e) => e.description)).toEqual(['Gas', undefined]);
      expect(store().rideOffers[0]!.passenger_ids).toEqual(['u2']);
    });

    it('leaves one row, the server one, once Try again sends it', async () => {
      await store().createPackingItem('crew-1', { label: 'Lamp' });
      useUIStore.setState({ offlineMode: false });
      serve(refusal);
      await drainQueue();
      await resync();
      serve(envelope({ item: theirs('real', { claimed: false }) }));
      await retryFailed(useUIStore.getState().failedSync[0]!);
      expect(list('packingItems').map((row) => row.id)).toEqual(['real', 'i']);
      await resync();
      expect(states('packingItems')).toEqual([null]);
    });
  });

  // ── Online path + PUT/DELETE are unaffected ──────────────────────────────
  describe('online + non-POST paths are unaffected (guardrail)', () => {
    it('online createPoll fetches and inserts the real poll (no _optimistic)', async () => {
      useUIStore.setState({ offlineMode: false });
      const realPoll = {
        id: 'real-poll-id',
        crew_id: 'crew-1',
        created_by: 'u1',
        question: 'Q?',
        options: ['a', 'b'],
        votes: [],
        closes_at: null,
        closed: false,
        created_at: '2026-06-03T00:00:00Z',
      };
      fetchSpy.mockResolvedValue(envelope({ poll: realPoll }));

      const poll = await useCrewStore.getState().createPoll('crew-1', { question: 'Q?', options: ['a', 'b'] });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(poll.id).toBe('real-poll-id');
      expect(poll._optimistic).toBeUndefined();
      const polls = useCrewStore.getState().polls;
      expect(polls).toHaveLength(1);
      expect(polls[0]!.id).toBe('real-poll-id');
      // Nothing queued.
      expect(readQueue()).toHaveLength(0);
    });

    // Both PUTs are partial, so each edit must reach the server, in order.
    const editPoint = (body: UpdateCrewMeetingPointRequest) => useCrewStore.getState().updateMeetingPoint('crew-1', 'x1', body);
    const editRide = (body: UpdateCrewRideOfferRequest) => useCrewStore.getState().updateRideOffer('crew-1', 'x1', body);
    it.each<[string, () => Promise<unknown>[], object[]]>([
      [
        'meeting-points',
        () => [editPoint({ meetAt: '2026-06-03T20:00:00Z' }), editPoint({ label: 'Gate B' })],
        [{ meetAt: '2026-06-03T20:00:00Z' }, { label: 'Gate B' }],
      ],
      ['rides', () => [editRide({ departTime: null }), editRide({ note: 'Blue van' })], [{ departTime: null }, { note: 'Blue van' }]],
    ])('two different offline edits of one row under /%s both queue and replay in order', async (path, edits, bodies) => {
      useUIStore.setState({ offlineMode: true });
      await Promise.all(edits());

      expect(fetchSpy).not.toHaveBeenCalled();
      const q = readQueue();
      expect(q.map((m) => [m.method, m.body])).toEqual(bodies.map((b) => ['PUT', b]));
      expect(new Set(q.map((m) => m.clientId)).size).toBe(2);
      // Not a POST id, so the create reconciler never touches it.
      expect(q.some((m) => m.clientId.startsWith('POST:'))).toBe(false);

      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({}));
      await drainQueue();

      const sent = fetchSpy.mock.calls.map(([url, init]) => [init.method, String(url), JSON.parse(init.body)]);
      expect(sent).toEqual(bodies.map((b) => ['PUT', expect.stringMatching(new RegExp(`/crews/crew-1/${path}/x1$`)), b]));
      expect(readQueue()).toHaveLength(0);
    });

    it('offline deleteMeetingPoint (DELETE) removes locally + queues, no reconciler interference', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({
        meetingPoints: [
          {
            id: 'mp-1',
            crew_id: 'crew-1',
            created_by: 'u1',
            label: 'X',
            location: 'N',
            type: 'custom',
            meet_at: null,
            stage_reference: null,
            active: true,
            created_at: '2026-06-03T00:00:00Z',
          },
        ],
      });
      await useCrewStore.getState().deleteMeetingPoint('crew-1', 'mp-1');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(useCrewStore.getState().meetingPoints).toHaveLength(0);
      const q = readQueue();
      expect(q).toHaveLength(1);
      expect(q[0]!.method).toBe('DELETE');
    });
  });

  // ── Write honesty: a queued write must never read as "sent" ───────────────
  // PRODUCT.md principle 3: "Never lose a write, and never lie about one."
  // The UI picks its success copy from the store's outcome, so the store must
  // tell the caller whether the server acknowledged the write or it is queued.
  describe('write outcome honesty (queued is not sent)', () => {
    const expense = { description: 'Tacos', amount: 30, splitWith: [], category: 'food' };

    it('addExpense reports an offline-queued create as queued, not sent', async () => {
      useUIStore.setState({ offlineMode: true });
      const outcome = await useCrewStore.getState().addExpense('crew-1', expense);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(outcome).toBe('queued');
      expect(writeOutcomeMessage(outcome, 'Expense added')).toBe(QUEUED_WRITE_MESSAGE);
      // The row the UI renders carries the pending marker until the server acks.
      expect(isPending(useCrewStore.getState().expenses[0])).toBe(true);
    });

    it('addExpense reports a server-acknowledged create as sent', async () => {
      fetchSpy.mockResolvedValue(envelope({ id: 'e1' }));
      const outcome = await useCrewStore.getState().addExpense('crew-1', expense);
      expect(outcome).toBe('sent');
    });

    it('a queued meeting point or ride edit is returned as pending, but its stored row stays editable', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({
        meetingPoints: [{ id: 'm1', label: 'Gate' } as never],
        rideOffers: [{ id: 'r1', note: 'Van' } as never],
      });
      const point = await useCrewStore.getState().updateMeetingPoint('crew-1', 'm1', { label: 'Gate B' });
      const ride = await useCrewStore.getState().updateRideOffer('crew-1', 'r1', { note: 'Blue van' });
      expect([point.label, ride.note]).toEqual(['Gate B', 'Blue van']);
      expect([isPending(point), isPending(ride)]).toEqual([true, true]);
      // Mobile hides Edit and Remove on a pending row.
      const { meetingPoints, rideOffers } = useCrewStore.getState();
      expect([isPending(meetingPoints[0]), isPending(rideOffers[0])]).toEqual([false, false]);
    });

    it('settleExpense reports an offline-queued settlement as queued, not sent', async () => {
      useUIStore.setState({ offlineMode: true });
      const outcome = await useCrewStore.getState().settleExpense('crew-1', { toUserId: 'u2', amount: 12.5 });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(outcome).toBe('queued');
    });
  });

  describe('a settle-up recorded offline', () => {
    const plan = [
      { fromUserId: 'u1', toUserId: 'u2', amount: 12.5, amountCents: 1250 },
      { fromUserId: 'u1', toUserId: 'u3', amount: 4, amountCents: 400 },
    ];
    const settle = () => useCrewStore.getState().settleExpense('crew-1', { toUserId: 'u2', amount: 12.5 });
    const rows = () => [...useCrewStore.getState().unsentPayments, ...useCrewStore.getState().expenses];
    const waiting = () => isPaymentWaiting(rows(), 'u1', 'u2');
    const owedTo = () => useCrewStore.getState().settlements.map((s) => s.toUserId);
    const isSettlePost = (url: unknown) => String(url).endsWith('/expenses/settle');
    const settlePosts = () => fetchSpy.mock.calls.filter(([url]) => isSettlePost(url));
    const serverRow = {
      id: 'pay-1',
      crew_id: 'crew-1',
      paid_by: 'u1',
      description: 'Settlement payment',
      amount: '12.50',
      split_with: '["u2"]',
      category: 'settlement',
      created_at: '2026-06-03T00:00:00Z',
    };

    beforeEach(async () => {
      useAuthStore.setState({ user: { id: 'u1', username: 'ann', name: 'Ann', createdAt: '', updatedAt: '' } });
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({ settlements: plan as never });
      await settle();
    });

    it('shows as an unsent payment row to that person only, not as spending', () => {
      const expenses = rows();
      expect(expenses).toHaveLength(1);
      expect(expenses[0]).toMatchObject({
        id: readQueue()[0]!.clientId,
        category: 'settlement',
        paid_by: 'u1',
        paid_by_name: 'Ann',
        amount: 12.5,
        split_with: ['u2'],
        _optimistic: true,
      });
      expect(spendingExpenses(expenses)).toEqual([]);
      expect(waiting()).toBe(true);
      expect(isPaymentWaiting(expenses, 'u1', 'u3')).toBe(false);
    });

    it('becomes the sent payment after the drain and reads the plan again', async () => {
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockImplementation(async (url: unknown) =>
        envelope(isSettlePost(url) ? serverRow : { balances: [], settlements: [plan[1]], currency: 'EUR' }),
      );
      await drainQueue();

      const expenses = rows();
      expect(expenses).toHaveLength(1);
      expect(expenses[0]).toMatchObject({ id: 'pay-1', split_with: ['u2'], paid_by_name: 'Ann', _optimistic: false });
      expect(waiting()).toBe(false);
      await vi.waitFor(() => expect(useCrewStore.getState().expenseCurrency).toBe('EUR'));
      expect(owedTo()).toEqual(['u3']);
    });

    it('does not offer the old amount again when the plan cannot be read after the drain', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockImplementation(async (url: unknown) => {
        if (isSettlePost(url)) return envelope(serverRow);
        throw new TypeError('Failed to fetch');
      });
      await drainQueue();
      await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('Crew balances reload failed', expect.anything()));
      expect(owedTo()).toEqual(['u3']);
      warn.mockRestore();
    });

    it('shows the payment once when the server has it but its answer was lost, and sends it again with the old key', async () => {
      const [{ idempotencyKey }] = readQueue() as [QueuedMutation];
      const sentKeys: unknown[] = [];
      let answers = false;
      const listed = { ...serverRow, split_with: ['u2'], created_by: 'u1', created_at: new Date().toISOString() };
      fetchSpy.mockImplementation(async (url: unknown, init?: { headers?: Record<string, string> }) => {
        if (!isSettlePost(url)) {
          if (String(url).endsWith('/expenses')) return envelope([listed]);
          return envelope({ balances: [], settlements: [plan[1]] });
        }
        sentKeys.push(init?.headers?.['Idempotency-Key']);
        if (!answers) throw new TypeError('Failed to fetch');
        return envelope(listed);
      });
      useUIStore.setState({ offlineMode: false });
      await drainQueue();
      expect(readQueue()[0]).toMatchObject({ maybeSent: true });
      useUIStore.setState({ offlineMode: false });
      await useCrewStore.getState().loadExpenses('crew-1');
      expect(rows().map((e) => e.id)).toEqual(['pay-1']);
      answers = true;
      await drainQueue();
      expect(rows().map((e) => e.id)).toEqual(['pay-1']);
      expect(sentKeys).toEqual([idempotencyKey, idempotencyKey]);
    });

    it('keeps waiting when a reload lands before the payment is sent', async () => {
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockImplementation(async (url: unknown) =>
        envelope(String(url).endsWith('/settlement-plan') ? { balances: [], settlements: plan } : []),
      );
      await useCrewStore.getState().loadExpenses('crew-1');
      expect(waiting()).toBe(true);
    });

    describe('and another crew opened', () => {
      const openCrew = (id: string) => useCrewStore.getState().selectCrew(id);
      /** The server before (`sent: false`) and after it records the payment to u2. */
      const serve = () => {
        const server = { sent: false };
        fetchSpy.mockImplementation(async (url: unknown) => {
          const path = String(url);
          if (isSettlePost(path)) {
            server.sent = true;
            return envelope(serverRow);
          }
          if (path.endsWith('/settlement-plan')) return envelope({ balances: [], settlements: server.sent ? [plan[1]] : plan });
          return envelope(/\/crews\/crew-\d$/.test(path) ? { id: path.slice(-6), members: [] } : []);
        });
      };
      const planReads = () => fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/crew-1/expenses/settlement-plan')).length;

      beforeEach(async () => {
        useUIStore.setState({ offlineMode: false });
        serve();
        await openCrew('crew-2');
      });

      // The store remembers the last opened crew outside its state, and the other tests write to crew-1.
      afterEach(async () => {
        useUIStore.setState({ offlineMode: false });
        await openCrew('crew-1');
      });

      it('still waits back in the first crew, and the drain reads the plan again', async () => {
        await useCrewStore.getState().loadExpenses('crew-2');
        await openCrew('crew-1');
        await useCrewStore.getState().loadExpenses('crew-1');
        expect(owedTo()).toEqual(['u2', 'u3']);
        expect(waiting()).toBe(true);

        const readsBefore = planReads();
        await drainQueue();
        expect(waiting()).toBe(false);
        expect(owedTo()).toEqual(['u3']);
        await vi.waitFor(() => expect(planReads()).toBe(readsBefore + 1));
      });

      it('is sent without touching the open crew', async () => {
        useCrewStore.setState({ settlements: plan as never });
        await drainQueue();
        expect(settlePosts()).toHaveLength(1);
        expect(rows()).toEqual([]);
        expect(owedTo()).toEqual(['u2', 'u3']);
      });

      it('keeps a payment that is queued after the switch', async () => {
        useUIStore.setState({ offlineMode: true });
        await useCrewStore.getState().settleExpense('crew-1', { toUserId: 'u3', amount: 4 });
        expect(isPaymentWaiting(rows(), 'u1', 'u3')).toBe(true);
      });
    });

    it('reads the plan again after the drain when the row is gone', async () => {
      useUIStore.setState({ offlineMode: false });
      useCrewStore.setState({ unsentPayments: [] });
      fetchSpy.mockImplementation(async (url: unknown) =>
        envelope(isSettlePost(url) ? serverRow : { balances: [], settlements: [plan[1]] }),
      );
      await drainQueue();
      await vi.waitFor(() => expect(owedTo()).toEqual(['u3']));
    });

    it('stops waiting when the refused payment is dismissed', async () => {
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue({
        ok: false,
        status: 400,
        headers: { get: () => null },
        json: async () => ({ data: null, error: { message: 'Settlement target is not a crew member' } }),
      } as unknown as Response);
      await drainQueue();
      const [failed] = useUIStore.getState().failedSync;
      expect(waiting()).toBe(true);
      await dismissFailed(failed!.clientId);
      expect(waiting()).toBe(false);
    });

    it('a second payment after the first one synced is a separate payment', async () => {
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockImplementation(async (url: unknown) =>
        envelope(isSettlePost(url) ? serverRow : String(url).endsWith('/settlement-plan') ? { balances: [], settlements: plan } : []),
      );
      await drainQueue();
      expect(await settle()).toBe('sent');
      const keys = settlePosts().map(([, init]) => init.headers['Idempotency-Key']);
      expect(keys).toHaveLength(2);
      expect(new Set(keys).size).toBe(2);
    });
  });

  // ── T43: crew days and I'll be there queue and collapse ───────────────────
  describe('T43 offline writes', () => {
    it('setMyDays queues one write and a second change collapses onto the same clientId', async () => {
      useUIStore.setState({ offlineMode: true });
      const store = useCrewStore.getState();
      expect(await store.setMyDays('crew-1', 'u1', { days: [{ dayIndex: 0, answer: 'going' }] })).toBe('queued');
      await store.setMyDays('crew-1', 'u1', { days: [{ dayIndex: 0, answer: 'no' }] });
      expect(fetchSpy).not.toHaveBeenCalled();
      const q = readQueue();
      expect(q).toHaveLength(1);
      expect(q[0]!.clientId).toBe('PUT:/crews/crew-1/days:days-crew-1-u1');
      expect(useCrewStore.getState().crewDays).toEqual([{ userId: 'u1', dayIndex: 0, answer: 'no' }]);
    });

    it('setMeetingPointComing queues one write and collapses a second tap', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({ meetingPoints: [{ id: 'mp1', coming: [] } as never] });
      const store = useCrewStore.getState();
      expect(await store.setMeetingPointComing('crew-1', 'mp1', 'u1', true)).toBe('queued');
      await store.setMeetingPointComing('crew-1', 'mp1', 'u1', false);
      const q = readQueue();
      expect(q).toHaveLength(1);
      expect(q[0]!.clientId).toBe('PUT:/crews/crew-1/meeting-points/mp1/coming:coming-mp1-u1');
      expect(useCrewStore.getState().meetingPoints[0]!.coming).toEqual([]);
    });
  });

  // ── T30: edits, seats and batch adds queue honestly ───────────────────────
  describe('T30 offline writes', () => {
    const row = {
      id: 'e1',
      crew_id: 'crew-1',
      paid_by: 'u1',
      paid_by_name: 'A',
      description: 'Gas',
      amount: 40,
      split_with: ['u1', 'u2'],
      category: 'transport',
      created_at: '2026-06-03T00:00:00Z',
    };

    it('updateExpense queues, merges the request and marks the row pending', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({ expenses: [row] });
      const outcome = await useCrewStore.getState().updateExpense('crew-1', 'e1', {
        description: 'Gas',
        amount: 60,
        splitWith: ['u1', 'u2'],
        category: 'transport',
        shares: [
          { userId: 'u1', cents: 2000 },
          { userId: 'u2', cents: 4000 },
        ],
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(outcome).toBe('queued');
      const after = useCrewStore.getState().expenses[0]!;
      expect(after.amount).toBe(60);
      expect(after.split_amounts).toEqual({ u1: 2000, u2: 4000 });
      expect(isPending(after)).toBe(true);
      const q = readQueue();
      expect(q).toHaveLength(1);
      expect(q[0]!.method).toBe('PUT');
    });

    it('takeRideSeat queues and keeps the optimistic seat', async () => {
      useUIStore.setState({ offlineMode: true });
      useCrewStore.setState({
        rideOffers: [{ id: 'r1', crew_id: 'crew-1', created_by: 'u2', passenger_ids: [] } as never],
      });
      const outcome = await useCrewStore.getState().takeRideSeat('crew-1', 'r1', 'u1');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(outcome).toBe('queued');
      expect(useCrewStore.getState().rideOffers[0]!.passenger_ids).toEqual(['u1']);
    });

    it('a read keeps the packing item and the ride that wait in the website queue', async () => {
      useUIStore.setState({ offlineMode: true });
      const item = await useCrewStore.getState().createPackingItem('crew-1', { label: 'Lamp' });
      const ride = await useCrewStore.getState().createRideOffer('crew-1', { note: 'Van' });
      setWaiting([{ clientId: item.id }, { clientId: ride.id }]);
      try {
        fetchSpy.mockResolvedValue(envelope([]));
        await useCrewStore.getState().loadPacking('crew-1');
        await useCrewStore.getState().loadRides('crew-1');
        const { packingItems, rideOffers } = useCrewStore.getState();
        expect([...packingItems, ...rideOffers].map((r) => r.id)).toEqual([item.id, ride.id]);
      } finally {
        setWaiting([]);
      }
    });

    it('addPackingItems placeholders are dropped by the next loadPacking', async () => {
      useUIStore.setState({ offlineMode: true });
      const outcome = await useCrewStore.getState().addPackingItems('crew-1', ['Tent', 'Cooler']);
      expect(outcome).toBe('queued');
      const placeholders = useCrewStore.getState().packingItems;
      expect(placeholders).toHaveLength(2);
      expect(placeholders.every((p) => p._optimistic === true)).toBe(true);
      expect(placeholders[1]!.id.endsWith('-1')).toBe(true);

      fetchSpy.mockResolvedValue(envelope({ items: [] }));
      await useCrewStore.getState().loadPacking('crew-1');
      expect(useCrewStore.getState().packingItems).toHaveLength(0);
    });
  });

  describe('a Lost position queued before another status', () => {
    const pin = { lat: 1, lng: 2 };
    const update = (request: UpdateCrewMemberStatusRequest) => useCrewStore.getState().updateMyStatus('crew-1', request, 'u1');

    beforeEach(() => useCrewStore.setState({ crewStatuses: [] }));

    it.each<[string, UpdateCrewMemberStatusRequest]>([
      ['a preset', { status: 'at-stage', note: 'Main' }],
      ['Clear', { status: null, targetMeetingPointId: null, etaMinutes: null, note: null }],
    ])('is sent with %s, at the time my own row shows', async (_name, next) => {
      useUIStore.setState({ offlineMode: true });
      await update({ status: 'lost', position: pin });
      const lostAt = useCrewStore.getState().crewStatuses[0]!.location_captured_at;
      await new Promise((r) => setTimeout(r, 5));
      await update(next);

      const mine = useCrewStore.getState().crewStatuses[0]!;
      expect(mine).toMatchObject({ status: next.status, location_captured_at: lostAt });
      expect(mine.updated_at).not.toBe(lostAt);

      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({ status: { user_id: 'u1' } }));
      await drainQueue();

      expect(fetchSpy.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
        { ...next, capturedAt: mine.updated_at, position: { ...pin, capturedAt: lostAt } },
      ]);
      expect(readQueue()).toHaveLength(0);
    });
  });

  // ── Packing PUTs are partial, so each one must reach the server, in order ──
  describe('offline packing edits of one item', () => {
    const claim = { claimed: true, broughtBy: 'u1' };
    const packed = { packed: true };
    const release = { claimed: false, broughtBy: null };
    const rename = { label: 'Big tent' };

    it.each([
      ['claim then packed', [claim, packed]],
      ['rename then claim', [rename, claim]],
      ['claim, packed, then release', [claim, packed, release]],
    ])('%s: queues every patch and replays them in order', async (_name, patches) => {
      useUIStore.setState({ offlineMode: true });
      for (const patch of patches) await useCrewStore.getState().updatePackingItem('crew-1', 'p1', patch);

      expect(fetchSpy).not.toHaveBeenCalled();
      const q = readQueue();
      expect(q.map((m) => m.body)).toEqual(patches);
      expect(new Set(q.map((m) => m.clientId)).size).toBe(patches.length);

      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValue(envelope({ item: { id: 'p1' } }));
      await drainQueue();

      const sent = fetchSpy.mock.calls.map(([url, init]) => [init.method, String(url), JSON.parse(init.body)]);
      expect(sent).toEqual(patches.map((p) => ['PUT', expect.stringMatching(/\/crews\/crew-1\/packing\/p1$/), p]));
      expect(readQueue()).toHaveLength(0);
    });
  });
});

describe('a packing claim shows before the server answers', () => {
  const tent = { id: 'p1', crew_id: 'crew-1', created_by: 'u2', label: 'Tent', claimed: false, brought_by: null, packed: false, created_at: '' };
  let answer: (res: Response) => void;

  beforeEach(() => {
    resetStore();
    useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
    useAuthStore.setState({ user: { id: 'u1', username: 'ann', createdAt: '', updatedAt: '' } });
    Object.defineProperty(navigator, 'onLine', { writable: true, value: true });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; })));
    useCrewStore.setState({ packingItems: [tent] });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const refused = () =>
    ({
      ok: false,
      status: 409,
      headers: { get: () => null },
      json: async () => ({ data: null, error: { message: 'Sam is already bringing this.' } }),
    }) as unknown as Response;
  const row = () => useCrewStore.getState().packingItems[0]!;
  const claim = async () => {
    const done = useCrewStore.getState().updatePackingItem('crew-1', 'p1', { claimed: true });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    return done;
  };

  it('releases and unpacks at once, and restores both when the server refuses', async () => {
    const held = { claimed: true, brought_by: 'u1', packed: true };
    useCrewStore.setState({ packingItems: [{ ...tent, ...held }] });
    const done = useCrewStore.getState().updatePackingItem('crew-1', 'p1', { claimed: false });
    expect(row()).toMatchObject({ claimed: false, brought_by: null, packed: false });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    answer(refused());
    await expect(done).rejects.toThrow();
    expect(row()).toMatchObject(held);
  });

  it('claims at once and undoes it when the server refuses', async () => {
    const done = useCrewStore.getState().updatePackingItem('crew-1', 'p1', { claimed: true });
    expect(row()).toMatchObject({ claimed: true, brought_by: 'u1' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    answer(refused());
    await expect(done).rejects.toThrow();
    expect(row()).toMatchObject({ claimed: false, brought_by: null, label: 'Tent' });
  });

  it('keeps a claim that arrived by socket while mine was in flight', async () => {
    const done = claim();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    useCrewStore.setState({ packingItems: [{ ...tent, claimed: true, brought_by: 'sam' }] });
    answer(refused());
    await expect(done).rejects.toThrow();
    expect(row()).toMatchObject({ claimed: true, brought_by: 'sam' });
  });
});
