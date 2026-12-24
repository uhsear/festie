import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api } from '../api';
import { drainQueue, retryFailed, type QueuedMutation } from '../offlineQueue';
import { bulkPickClientId, changedPickDeltas, legacyPickBody, pickDeltaBody, registerLocalPicks } from '../pickDeltas';
import { useUIStore } from '../../stores/uiStore';
import { getStorage } from '../../platform/storage';

const QUEUE_KEY = 'festie-offline-queue';
const FAILED_KEY = 'festie-offline-failed';

describe('pick delta helpers', () => {
  it('builds a body with only the deltas, never the whole map', () => {
    expect(pickDeltaBody({ s1: 'must', s2: null })).toEqual({ pickDeltas: { s1: 'must', s2: null } });
  });

  it('refuses an empty delta, which the server would reject as a validation error', () => {
    expect(() => pickDeltaBody({})).toThrow('at least one set');
  });

  it('diffs only the sets whose pick changed, and never emits a removal', () => {
    expect(changedPickDeltas({ a: 'must', b: 'maybe' }, { a: 'must', b: 'must', c: 'maybe' })).toEqual({
      b: 'must',
      c: 'maybe',
    });
  });

  it('gives each bulk write its own clientId', () => {
    expect(bulkPickClientId('p1')).not.toBe(bulkPickClientId('p1'));
  });

  describe('legacyPickBody', () => {
    const body = pickDeltaBody({ s1: 'must' });
    const oldServer = { status: 400, code: 'VALIDATION_ERROR', message: 'At least one field required' };
    afterEach(() => registerLocalPicks(null));

    it('builds the whole map from the local picks of the profile the path names', () => {
      registerLocalPicks((id) => (id === 'p1' ? { s1: 'must', s2: 'maybe' } : null));
      expect(legacyPickBody('/profiles/p1', body, oldServer)).toEqual({ picks: { s1: 'must', s2: 'maybe' } });
      expect(legacyPickBody('/profiles/p2', body, oldServer)).toBeNull();
    });
    it('resends an empty map when the local profile has no picks left', () => {
      registerLocalPicks(() => ({}));
      expect(legacyPickBody('/profiles/p1', pickDeltaBody({ s1: null }), oldServer)).toEqual({ picks: {} });
    });
    it('applies the entry delta over a local map that lacks its set, so the pick is not dropped', () => {
      registerLocalPicks(() => ({ s1: 'must' }));
      expect(legacyPickBody('/profiles/p1', pickDeltaBody({ s2: 'maybe' }), oldServer)).toEqual({ picks: { s1: 'must', s2: 'maybe' } });
      registerLocalPicks(() => ({}));
      expect(legacyPickBody('/profiles/p1', pickDeltaBody({ s2: 'maybe' }), oldServer)).toEqual({ picks: { s2: 'maybe' } });
    });
    it('applies a null delta over a local map that still holds the set', () => {
      registerLocalPicks(() => ({ s1: 'must', s2: 'maybe' }));
      expect(legacyPickBody('/profiles/p1', pickDeltaBody({ s2: null }), oldServer)).toEqual({ picks: { s1: 'must' } });
    });
    it('prefers a legacyPicks map in the body (older app versions, guest merge) over the local map', () => {
      const old = { pickDeltas: { s1: 'must' }, legacyPicks: { s1: 'must', s3: 'maybe' } };
      expect(legacyPickBody('/profiles/p1', old, oldServer)).toEqual({ picks: { s1: 'must', s3: 'maybe' } });
      registerLocalPicks(() => ({}));
      expect(legacyPickBody('/profiles/p1', old, oldServer)).toEqual({ picks: { s1: 'must', s3: 'maybe' } });
    });
    it('keeps the account and guest picks when the store holds a stale pre-merge profile', () => {
      // The server profile had a1; the store has not seen it yet. A local-first base would erase a1.
      registerLocalPicks(() => ({}));
      const guestMerge = { ...pickDeltaBody({ g1: 'maybe', g2: 'must' }), legacyPicks: { a1: 'must', g1: 'maybe', g2: 'must' } };
      expect(legacyPickBody('/profiles/p1', guestMerge, oldServer)).toEqual({ picks: { a1: 'must', g1: 'maybe', g2: 'must' } });
    });
    it('returns null when no whole map is known, so the 400 surfaces', () => {
      expect(legacyPickBody('/profiles/p1', body, oldServer)).toBeNull();
    });
    it('returns null for a validation error from a server that knows deltas', () => {
      registerLocalPicks(() => ({ s1: 'must' }));
      expect(
        legacyPickBody('/profiles/p1', body, { status: 400, code: 'VALIDATION_ERROR', message: 'pickDeltas: pickDeltas needs at least one set' }),
      ).toBeNull();
      expect(legacyPickBody('/profiles/p1', body, { status: 400, code: 'VALIDATION_ERROR' })).toBeNull();
    });
    it('returns null for other failures, other paths and bodies that are not delta writes', () => {
      registerLocalPicks(() => ({ s1: 'must' }));
      expect(legacyPickBody('/profiles/p1', body, { status: 400, code: 'INVALID_INPUT' })).toBeNull();
      expect(legacyPickBody('/profiles/p1', body, { status: 409, code: 'VERSION_MISMATCH' })).toBeNull();
      expect(legacyPickBody('/profiles/p1', body, { status: 500 })).toBeNull();
      expect(legacyPickBody('/profiles/p1', { picks: {} }, oldServer)).toBeNull();
      expect(legacyPickBody('/profiles/p1', undefined, oldServer)).toBeNull();
      expect(legacyPickBody('/profiles/p1/reminders', body, oldServer)).toBeNull();
      expect(legacyPickBody('/crews/c1/status', { ...body, legacyPicks: { s1: 'must' } }, oldServer)).toBeNull();
    });
  });
});

const reply = (status: number, error?: { code: string; message: string; unknownSetIds?: string[] }) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'x',
    headers: { get: () => null },
    json: async () => (error ? { data: null, error } : { data: { id: 'p1' }, error: null }),
  }) as unknown as Response;

const OLD_SERVER = reply(400, { code: 'VALIDATION_ERROR', message: 'At least one field required' });

type Sent = { url: string; body: Record<string, unknown>; key?: string };

describe('pick delta writes through api and the offline queue', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  const sent = (): Sent[] =>
    fetchSpy.mock.calls.map(([url, init]) => ({
      url: String(url),
      body: JSON.parse((init as { body: string }).body),
      key: (init as { headers: Record<string, string> }).headers['Idempotency-Key'],
    }));
  const queued = (): QueuedMutation[] => JSON.parse((getStorage().getItem(QUEUE_KEY) as string | null) ?? '[]');

  beforeEach(() => {
    getStorage().removeItem(QUEUE_KEY);
    getStorage().removeItem(FAILED_KEY);
    useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
    fetchSpy = vi.fn(async () => reply(200));
    vi.stubGlobal('fetch', fetchSpy);
    registerLocalPicks((id) => (id === 'p1' ? { s1: 'must', s2: 'maybe' } : null));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    registerLocalPicks(null);
  });

  const queueOffline = async () => {
    useUIStore.setState({ offlineMode: true });
    await api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }), { clientId: 'pick-p1-s1' });
    await api.put('/profiles/p1', pickDeltaBody({ s2: null }), { clientId: 'pick-p1-s2' });
    useUIStore.setState({ offlineMode: false });
  };

  it('replays each queued delta oldest-first with its own body, so picks it never named stay untouched', async () => {
    await queueOffline();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(queued().map((q) => q.body)).toEqual([
      { pickDeltas: { s1: 'must' } },
      { pickDeltas: { s2: null } },
    ]);

    await drainQueue();

    expect(sent().map((s) => s.body)).toEqual([
      { pickDeltas: { s1: 'must' } },
      { pickDeltas: { s2: null } },
    ]);
    expect(queued()).toEqual([]);
    expect(useUIStore.getState().failedSync).toEqual([]);
  });

  it('coalesces repeated offline toggles of one set into the latest delta', async () => {
    useUIStore.setState({ offlineMode: true });
    await api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }), { clientId: 'pick-p1-s1' });
    await api.put('/profiles/p1', pickDeltaBody({ s1: null }), { clientId: 'pick-p1-s1' });
    expect(queued()).toHaveLength(1);
    expect(queued()[0]!.body).toMatchObject({ pickDeltas: { s1: null } });
  });

  it('surfaces a rejected replay in failedSync with its body instead of dropping it', async () => {
    await queueOffline();
    fetchSpy.mockResolvedValueOnce(reply(400, { code: 'INVALID_INPUT', message: 'Pick references an unknown set' }));

    await drainQueue();

    const failed = useUIStore.getState().failedSync;
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ clientId: 'pick-p1-s1', error: 'Pick references an unknown set. Dismiss it and make the change again.' });
    expect(failed[0]!.body).toMatchObject({ pickDeltas: { s1: 'must' } });
    expect(sent()).toHaveLength(2); // the next entry still replays
    expect(queued()).toEqual([]);
  });

  it('replays a coalesced per-set entry after a bulk entry queued between its two writes', async () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 10));
    useUIStore.setState({ offlineMode: true });
    await api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }), { clientId: 'pick-p1-s1' });
    await api.put('/profiles/p1', pickDeltaBody({ s1: null }), { clientId: bulkPickClientId('p1') });
    await api.put('/profiles/p1', pickDeltaBody({ s1: 'maybe' }), { clientId: 'pick-p1-s1' });
    useUIStore.setState({ offlineMode: false });

    await drainQueue();

    expect(sent().map((s) => s.body.pickDeltas)).toEqual([{ s1: null }, { s1: 'maybe' }]);
    vi.restoreAllMocks();
  });

  describe('a held bulk write and a later write of one of its sets', () => {
    const BOOM = { code: 'INTERNAL', message: 'boom' };
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const bulk = (body: object = pickDeltaBody({ s1: 'must', s2: 'must' })) => api.put('/profiles/p1', body, { clientId: 'bulk-p1-1' });
    const unpick = () => api.put('/profiles/p1', pickDeltaBody({ s1: null }), { clientId: 'pick-p1-s1' });
    const offline = async (write: () => Promise<unknown>) => {
      useUIStore.setState({ offlineMode: true });
      await write();
      useUIStore.setState({ offlineMode: false });
      await tick(); // entries are compared by age
    };

    it('does not bring the pick back when the later write went out directly', async () => {
      await offline(bulk);
      fetchSpy.mockResolvedValueOnce(reply(500, BOOM));
      await drainQueue();
      await unpick();
      await drainQueue();
      expect(sent().slice(1).map((s) => s.body)).toEqual([{ pickDeltas: { s1: null } }, { pickDeltas: { s2: 'must' } }]);
      expect(queued()).toEqual([]);
    });

    it('does not bring the pick back when the later write was queued and sent in the pass that held the bulk', async () => {
      await offline(bulk);
      await offline(unpick);
      fetchSpy.mockResolvedValueOnce(reply(500, BOOM));
      await drainQueue();
      await drainQueue();
      expect(sent().slice(1).map((s) => s.body)).toEqual([{ pickDeltas: { s1: null } }, { pickDeltas: { s2: 'must' } }]);
    });

    it.each([
      ['a bulk whose sets were each unpicked later', [['bulk-p1-1', { s1: 'must', s2: 'must' }], ['pick-p1-s1', { s1: null }], ['pick-p1-s2', { s2: null }]]],
      ['a pick that a later bulk covers', [['pick-p1-s1', { s1: 'must' }], ['bulk-p1-1', { s1: 'maybe', s2: 'must' }]]],
    ] as const)('never replays %s, once the later writes went out in the pass that held it', async (_n, writes) => {
      for (const [clientId, deltas] of writes) await offline(() => api.put('/profiles/p1', pickDeltaBody(deltas), { clientId }));
      fetchSpy.mockResolvedValueOnce(reply(500, BOOM));
      await drainQueue();
      expect(queued()).toEqual([]);
      await drainQueue();
      expect(sent().slice(1).map((s) => s.body)).toEqual(writes.slice(1).map(([, pickDeltas]) => ({ pickDeltas })));
    });

    it('drops a bulk that has no other set once the later write is sent, and never sends an empty delta', async () => {
      await offline(() => bulk(pickDeltaBody({ s1: 'must' })));
      await unpick();
      await drainQueue();
      expect(sent().map((s) => s.body)).toEqual([{ pickDeltas: { s1: null } }]);
      expect(useUIStore.getState().pendingSync).toBe(0);
    });

    it('leaves a bulk of another profile, and one queued after the direct write started', async () => {
      await offline(() => api.put('/profiles/p2', pickDeltaBody({ s1: 'must' }), { clientId: 'bulk-p2-1' }));
      let answer!: (r: Response) => void;
      fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
      const direct = unpick();
      await vi.waitFor(() => expect(answer).toBeDefined());
      await tick();
      useUIStore.setState({ offlineMode: true });
      await bulk();
      answer(reply(200));
      await direct;
      await vi.waitFor(() => expect(queued()).toEqual([]));
      expect(sent().slice(1).map((s) => s.body)).toEqual([{ pickDeltas: { s1: 'must' } }, { pickDeltas: { s1: 'must', s2: 'must' } }]);
    });

    describe('queued again later', () => {
      const refuse = (status: number) => fetchSpy.mockResolvedValueOnce(reply(status, BOOM));
      const failed = (clientId: string) => useUIStore.getState().failedSync.find((f) => f.clientId === clientId)!;
      const bodies = (from: number) => sent().slice(from).map((s) => s.body.pickDeltas);

      it('leaves a held newer pick alone on Try again, and sends only the other sets', async () => {
        await offline(bulk);
        refuse(400);
        await drainQueue();
        await offline(unpick);
        refuse(500);
        await retryFailed(failed('bulk-p1-1'));
        expect(bodies(1)).toEqual([{ s1: null }, { s2: 'must' }]);
        expect(queued().map((q) => q.body)).toEqual([{ pickDeltas: { s1: null } }]);
        await drainQueue();
        expect(bodies(3)).toEqual([{ s1: null }]);
        expect(queued()).toEqual([]);
        expect(useUIStore.getState().failedSync).toEqual([]);
      });

      it.each(['directly', 'by a drain'])('does not bring back a pick on Try again once its removal was sent %s', async (how) => {
        await offline(bulk);
        refuse(400);
        await drainQueue();
        if (how === 'directly') await unpick();
        else {
          await offline(unpick);
          await drainQueue();
        }
        expect(failed('bulk-p1-1').body).toEqual({ pickDeltas: { s2: 'must' } });
        await retryFailed(failed('bulk-p1-1'));
        expect(bodies(1)).toEqual([{ s1: null }, { s2: 'must' }]);
        expect(useUIStore.getState().failedSync).toEqual([]);
      });

      it('forgets a failed bulk once newer pick writes set all of its sets, but not one of another profile or a newer one', async () => {
        const row = (clientId: string, url: string, madeAt?: number) => ({
          clientId, label: 'x', method: 'PUT', url, body: { pickDeltas: { s1: 'must' } }, error: 'x', at: 1, madeAt,
        });
        useUIStore.setState({
          failedSync: [row('bulk-p1-1', '/profiles/p1'), row('bulk-p2-1', '/profiles/p2'), row('bulk-p1-2', '/profiles/p1', Date.now() + 60_000)],
        });
        await api.put('/profiles/p1', pickDeltaBody({ s1: null, s3: 'must' }), { clientId: 'bulk-p1-3' });
        expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['bulk-p2-1', 'bulk-p1-2']);
      });

      it('sends all sets on Try again when the held pick is older', async () => {
        await offline(() => api.put('/profiles/p1', pickDeltaBody({ s1: 'maybe' }), { clientId: 'pick-p1-s1' }));
        await offline(bulk);
        refuse(500);
        refuse(400);
        await drainQueue();
        refuse(500);
        await retryFailed(failed('bulk-p1-1'));
        expect(bodies(2)).toEqual([{ s1: 'maybe' }, { s1: 'must', s2: 'must' }]);
        expect(queued()).toEqual([]);
      });

      it('keeps the newer of two failed writes when both are tried again offline', async () => {
        await offline(bulk);
        refuse(400);
        await drainQueue();
        await offline(() => api.put('/profiles/p1', pickDeltaBody({ s1: null, s3: 'must' }), { clientId: 'bulk-p1-2' }));
        refuse(400);
        await drainQueue();
        await offline(() => retryFailed(failed('bulk-p1-1')));
        await offline(() => retryFailed(failed('bulk-p1-2')));
        await drainQueue();
        expect(bodies(2)).toEqual([{ s1: 'must', s2: 'must' }, { s1: null, s3: 'must' }]);
      });

      it('leaves a pick made while the write was on the wire alone when that write times out', async () => {
        let fail!: (e: Error) => void;
        fetchSpy.mockImplementationOnce(() => new Promise<Response>((_, reject) => (fail = reject)));
        const direct = bulk();
        await vi.waitFor(() => expect(fail).toBeDefined());
        await tick();
        useUIStore.setState({ offlineMode: true });
        await unpick();
        fail(new TypeError('Network request failed'));
        await direct;
        expect(queued().map((q) => q.body)).toEqual([{ pickDeltas: { s1: null } }, { pickDeltas: { s2: 'must' } }]);
      });
    });

    it('still resends a shortened guest merge as the whole map to an old server', async () => {
      await offline(() => bulk({ ...pickDeltaBody({ s1: 'must', s2: 'must' }), legacyPicks: { a1: 'maybe', s2: 'must' } }));
      await unpick();
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);
      await drainQueue();
      expect(sent().at(-1)!.body).toEqual({ picks: { a1: 'maybe', s2: 'must' } });
    });
  });

  describe('note and reminder deltas', () => {
    const BOOM = reply(500, { code: 'INTERNAL', message: 'boom' });
    const REFUSED = reply(400, { code: 'INVALID_INPUT', message: 'no' });
    const save = (field: string, set: string, value: unknown) =>
      api.put('/profiles/p1', { [`${field}Deltas`]: { [set]: value } }, { clientId: `set-${field}-p1-${set}` });
    const offline = async (write: () => Promise<unknown>) => {
      useUIStore.setState({ offlineMode: true });
      await write();
      useUIStore.setState({ offlineMode: false });
      await new Promise((r) => setTimeout(r, 5)); // entries are compared by age
    };
    /** What an older app version left in the queue: the whole map under a per-set id. */
    const oldEntry = (field: string, map: object) => () =>
      api.put('/profiles/p1', { [`${field}s`]: map }, { clientId: `${field}-p1-a` });

    it.each([['note', 'x', 'y', 'z'], ['reminder', 5, 10, 15]] as const)('queues each %s by set, and only the newest value of one set', async (field, a, b, a2) => {
      await offline(() => save(field, 'a', a));
      await offline(() => save(field, 'b', b));
      await offline(() => save(field, 'a', a2));
      await drainQueue();
      expect(sent().map((s) => s.body)).toEqual([{ [`${field}Deltas`]: { b } }, { [`${field}Deltas`]: { a: a2 } }]);
    });

    it.each([
      ['note', { a: 'old', b: 'keep' }, 'new', { a: 'new', b: 'keep' }],
      ['reminder', { a: 5, b: 10 }, null, { b: 10 }],
    ] as const)('a held whole %s map takes a newer delta, sent directly or by a drain', async (field, map, value, left) => {
      for (const direct of [true, false]) {
        fetchSpy.mockClear();
        await offline(oldEntry(field, map));
        if (!direct) await offline(() => save(field, 'a', value));
        fetchSpy.mockResolvedValueOnce(BOOM);
        await drainQueue();
        if (direct) await save(field, 'a', value);
        await drainQueue();
        expect(sent().slice(1).map((s) => s.body)).toEqual([{ [`${field}Deltas`]: { a: value } }, { [`${field}s`]: left }]);
        expect(queued()).toEqual([]);
      }
    });

    it.each(['sent', 'still queued'])('Try again on a failed whole map keeps a newer note that is %s', async (state) => {
      await offline(oldEntry('note', { a: 'old', b: 'keep' }));
      fetchSpy.mockResolvedValueOnce(REFUSED);
      await drainQueue();
      if (state === 'sent') await save('note', 'a', 'new');
      else await offline(() => save('note', 'a', 'new'));
      await retryFailed(useUIStore.getState().failedSync[0]!);
      expect(sent().slice(1).map((s) => s.body)).toEqual([{ noteDeltas: { a: 'new' } }, { notes: { a: 'new', b: 'keep' } }]);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });

    it.each([
      ['note', 'held', { a: 'old', b: 'x' }, 'new', { a: 'new', b: 'x' }],
      ['note', 'failed', { a: 'old', b: 'x' }, 'new', { a: 'new', b: 'x' }],
      ['reminder', 'held', { a: 5, b: 10 }, null, { b: 10 }],
      ['reminder', 'failed', { a: 5, b: 10 }, null, { b: 10 }],
    ] as const)('never sends an old whole %s map that is %s once an old server took a newer one', async (field, state, map, value, local) => {
      registerLocalPicks(() => local);
      await offline(oldEntry(field, map));
      fetchSpy.mockResolvedValueOnce(state === 'held' ? BOOM : REFUSED);
      await drainQueue();
      expect([queued().length, useUIStore.getState().failedSync.length]).toEqual(state === 'held' ? [1, 0] : [0, 1]);

      fetchSpy.mockResolvedValueOnce(OLD_SERVER);
      await save(field, 'a', value);
      await drainQueue();

      expect(sent().slice(1).map((s) => s.body)).toEqual([{ [`${field}Deltas`]: { a: value } }, { [`${field}s`]: local }]);
      expect(queued()).toEqual([]);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });

    it('resends the whole map to an old server, and lists the write when no map is known', async () => {
      const maps = { picks: { s1: 'must' }, notes: { a: 'x' }, reminders: { a: 5, b: 10 } };
      registerLocalPicks((_id, field) => maps[field]);
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);
      await save('note', 'b', 'y');
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);
      await save('reminder', 'a', null);
      expect(sent().map((s) => s.body)).toEqual([
        { noteDeltas: { b: 'y' } }, { notes: { a: 'x', b: 'y' } },
        { reminderDeltas: { a: null } }, { reminders: { b: 10 } },
      ]);

      registerLocalPicks(null);
      await offline(() => save('note', 'b', 'y'));
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);
      await drainQueue();
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['set-note-p1-b']);
    });
  });

  it('keeps a replay queued when the edge answers for a dead origin', async () => {
    await queueOffline();
    fetchSpy.mockResolvedValue(reply(530));

    await drainQueue();

    expect(queued()).toHaveLength(2);
    expect(useUIStore.getState().failedSync).toEqual([]);
  });

  describe('a pick write that names a set the organizer removed', () => {
    const refused = (...unknownSetIds: string[]) =>
      reply(400, { code: 'INVALID_INPUT', message: 'Pick references an unknown set', unknownSetIds });

    it('resends the other sets under a fresh Idempotency-Key', async () => {
      fetchSpy.mockResolvedValueOnce(refused('s1'));

      await api.put('/profiles/p1', pickDeltaBody({ s1: 'must', s2: 'maybe', s3: null }), {
        clientId: 'bulk-p1-1',
        headers: { 'Idempotency-Key': 'k1' },
      });

      expect(sent()).toEqual([
        { url: expect.stringContaining('/profiles/p1'), body: { pickDeltas: { s1: 'must', s2: 'maybe', s3: null } }, key: 'k1' },
        { url: expect.stringContaining('/profiles/p1'), body: { pickDeltas: { s2: 'maybe', s3: null } }, key: 'k1:known' },
      ]);
    });

    it('saves the other sets of a replayed offline write', async () => {
      useUIStore.setState({ offlineMode: true });
      await api.put('/profiles/p1', pickDeltaBody({ s1: 'must', s2: 'maybe' }), { clientId: 'bulk-p1-1' });
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValueOnce(refused('s1'));

      await drainQueue();

      expect(sent().map((s) => s.body)).toEqual([{ pickDeltas: { s1: 'must', s2: 'maybe' } }, { pickDeltas: { s2: 'maybe' } }]);
      expect(queued()).toEqual([]);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });

    it.each([
      ['every set is gone', () => refused('s1', 's2')],
      ['the refusal names none of its sets', () => refused('s9')],
      ['the server does not name the sets', () => reply(400, { code: 'INVALID_INPUT', message: 'Pick references an unknown set' })],
    ])('shows the refusal after one send when %s', async (_name, answer) => {
      fetchSpy.mockResolvedValue(answer());
      await expect(api.put('/profiles/p1', pickDeltaBody({ s1: 'must', s2: 'maybe' }))).rejects.toMatchObject({ status: 400 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('resends once: a second refusal reaches the caller', async () => {
      fetchSpy.mockResolvedValueOnce(refused('s1')).mockResolvedValue(refused('s2'));
      await expect(api.put('/profiles/p1', pickDeltaBody({ s1: 'must', s2: 'maybe', s3: 'must' }))).rejects.toMatchObject({ status: 400 });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('old server without pick deltas', () => {
    it('resends an online delta write as the whole map under a fresh Idempotency-Key', async () => {
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);

      await api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }), {
        clientId: 'pick-p1-s1',
        headers: { 'Idempotency-Key': 'k1' },
      });

      expect(sent()).toEqual([
        { url: expect.stringContaining('/profiles/p1'), body: { pickDeltas: { s1: 'must' } }, key: 'k1' },
        { url: expect.stringContaining('/profiles/p1'), body: { picks: { s1: 'must', s2: 'maybe' } }, key: 'k1:legacy' },
      ]);
    });

    it('resends a replayed delta as the whole map, so the queued write still lands', async () => {
      await queueOffline();
      fetchSpy.mockResolvedValueOnce(OLD_SERVER).mockResolvedValueOnce(reply(200)).mockResolvedValueOnce(OLD_SERVER).mockResolvedValueOnce(reply(200));

      await drainQueue();

      expect(sent().map((s) => Object.keys(s.body))).toEqual([['pickDeltas'], ['picks'], ['pickDeltas'], ['picks']]);
      const [first, firstLegacy, second, secondLegacy] = sent();
      expect(firstLegacy!.key).toBe(`${first!.key}:legacy`);
      expect(secondLegacy!.key).toBe(`${second!.key}:legacy`);
      expect(first!.key).not.toBe(second!.key);
      expect(queued()).toEqual([]);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });

    it('queues the whole-map resend when the network drops during it', async () => {
      fetchSpy.mockResolvedValueOnce(OLD_SERVER).mockRejectedValueOnce(new TypeError('Failed to fetch'));

      await api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }), { clientId: 'pick-p1-s1' });

      expect(queued().map((q) => q.body)).toEqual([{ picks: { s1: 'must', s2: 'maybe' } }]);
    });

    it('does not resend a whole map after any other 400, and does not loop on a rejected resend', async () => {
      fetchSpy.mockResolvedValueOnce(reply(400, { code: 'INVALID_INPUT', message: 'Too many picks' }));
      await expect(api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }))).rejects.toMatchObject({ status: 400 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      fetchSpy.mockResolvedValue(OLD_SERVER);
      await expect(api.put('/profiles/p1', pickDeltaBody({ s1: 'must' }))).rejects.toMatchObject({ status: 400 });
      expect(fetchSpy).toHaveBeenCalledTimes(3);
    });

    it('leaves a whole-map write and other paths alone', async () => {
      fetchSpy.mockResolvedValue(OLD_SERVER);
      await expect(api.put('/profiles/p1', { picks: { s1: 'must' } })).rejects.toMatchObject({ status: 400 });
      await expect(api.put('/crews/c1/status', pickDeltaBody({ s1: 'must' }))).rejects.toMatchObject({ status: 400 });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('builds the whole map from local picks at resend time, not at enqueue time', async () => {
      await queueOffline();
      registerLocalPicks((id) => (id === 'p1' ? { s1: 'must', s4: 'must' } : null));
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);

      await drainQueue();

      expect(sent()[1]!.body).toEqual({ picks: { s1: 'must', s4: 'must' } });
      expect(queued()).toEqual([]);
    });

    it('still falls back for an entry an older app version queued with legacyPicks', async () => {
      registerLocalPicks(null);
      const entry = {
        clientId: 'pick-p1-s1',
        url: '/profiles/p1',
        method: 'PUT',
        body: { pickDeltas: { s1: 'must' }, legacyPicks: { s1: 'must', s9: 'maybe' } },
        createdAt: Date.now(),
        idempotencyKey: 'old-k',
      };
      getStorage().setItem(QUEUE_KEY, JSON.stringify([entry]));
      fetchSpy.mockResolvedValueOnce(OLD_SERVER);

      await drainQueue();

      expect(sent()[1]).toMatchObject({ body: { picks: { s1: 'must', s9: 'maybe' } }, key: 'old-k:legacy' });
      expect(queued()).toEqual([]);
    });

    it('surfaces the write in failedSync when no whole map is known, after one send', async () => {
      await queueOffline();
      registerLocalPicks(null);
      fetchSpy.mockResolvedValue(OLD_SERVER);

      await drainQueue();

      expect(sent().map((s) => Object.keys(s.body))).toEqual([['pickDeltas'], ['pickDeltas']]);
      expect(queued()).toEqual([]);
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['pick-p1-s1', 'pick-p1-s2']);
    });

    it('applies a fallback once when its response is lost and the replay falls back again', async () => {
      // A server without deltas behind the idempotency middleware: any <500 answer is cached per key.
      const cache = new Map<string, Response>();
      const applied: unknown[] = [];
      let dropNextApplyResponse = true;
      fetchSpy.mockImplementation(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
        const key = init.headers['Idempotency-Key']!;
        const hit = cache.get(key);
        if (hit) return hit;
        const body = JSON.parse(init.body) as { picks?: unknown };
        if (!body.picks) {
          cache.set(key, OLD_SERVER);
          return OLD_SERVER;
        }
        applied.push(body.picks);
        cache.set(key, reply(200));
        if (dropNextApplyResponse) {
          dropNextApplyResponse = false;
          throw new TypeError('Failed to fetch');
        }
        return reply(200);
      });
      await queueOffline();

      await drainQueue();
      expect(queued()).toHaveLength(2);
      useUIStore.setState({ offlineMode: false });
      await drainQueue();

      // Entry 1 applied once (its lost response replays from cache), then entry 2, in queue order.
      expect(applied).toHaveLength(2);
      expect(sent().map((s) => s.key)).toEqual([
        sent()[0]!.key,
        `${sent()[0]!.key}:legacy`,
        sent()[0]!.key,
        `${sent()[0]!.key}:legacy`,
        sent()[4]!.key,
        `${sent()[4]!.key}:legacy`,
      ]);
      expect(queued()).toEqual([]);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });
  });
});
