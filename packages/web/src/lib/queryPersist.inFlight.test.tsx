import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { persistQueryClientSubscribe, type PersistedClient } from '@tanstack/react-query-persist-client';
import { api } from '@festie/shared';
import { emptyCrewData, useCrewStore } from '@festie/shared/stores/crewStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import { createTestQueryClient } from '../test-utils';
import { buildPersistOptions, dropInFlightRow, insertInFlightRow, manageSavedCrewData, settleInFlightRow } from './queryPersist';

type Row = { id: string; type?: string; meet_at?: string | null };
const row = (id: string, extra: Partial<Row> = {}): Row => ({ id, ...extra });
const ids = (qc: QueryClient, key: string) => (qc.getQueryData<Row[]>([key, 'c1']) ?? []).map((r) => r.id);

describe('in-flight rows in the query cache', () => {
  it('inserts a flagged placeholder at once, first for polls and expenses', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['polls', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'polls', 'c1', (id) => row(id));
    expect(isInFlight(placeholder)).toBe(true);
    expect(ids(qc, 'polls')).toEqual([placeholder.id, 'old']);
    dropInFlightRow(qc, 'polls', 'c1', placeholder.id);
  });

  it('inserts a meeting point at the server sort position', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['meeting-points', 'c1'], [row('e', { type: 'emergency' }), row('d', { type: 'during' }), row('p', { type: 'post-show' })]);
    const placeholder = insertInFlightRow(qc, 'meeting-points', 'c1', (id) => row(id, { type: 'during' }));
    expect(ids(qc, 'meeting-points')).toEqual(['e', 'd', placeholder.id, 'p']);
    dropInFlightRow(qc, 'meeting-points', 'c1', placeholder.id);
  });

  it('settles in place under the placeholder key, so the row never remounts', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['expenses', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'expenses', 'c1', (id) => row(id));
    settleInFlightRow(qc, 'expenses', 'c1', placeholder.id, row('real'));
    expect(ids(qc, 'expenses')).toEqual(['real', 'old']);
    expect(rowKey(qc.getQueryData<Row[]>(['expenses', 'c1'])![0]!)).toBe(placeholder.id);
  });

  it('removes the placeholder on failure', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['polls', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'polls', 'c1', (id) => row(id));
    dropInFlightRow(qc, 'polls', 'c1', placeholder.id);
    expect(ids(qc, 'polls')).toEqual(['old']);
  });

  it('puts the placeholder back when a refetch lands while the POST is open', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['polls', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'polls', 'c1', (id) => row(id));
    // A refetch resolves with the server list, which does not know the placeholder.
    qc.setQueryData(['polls', 'c1'], [row('old'), row('other')]);
    expect(ids(qc, 'polls')).toEqual([placeholder.id, 'old', 'other']);
    settleInFlightRow(qc, 'polls', 'c1', placeholder.id, row('real'));
    // After the answer a later refetch no longer re-adds anything.
    qc.setQueryData(['polls', 'c1'], [row('real'), row('old')]);
    expect(ids(qc, 'polls')).toEqual(['real', 'old']);
  });
});

describe('persisted cache', () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('never writes an in-flight placeholder to storage', async () => {
    vi.useFakeTimers();
    const qc = createTestQueryClient();
    qc.setQueryData(['polls', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'polls', 'c1', (id) => row(id));
    const client: PersistedClient = {
      timestamp: Date.now(),
      buster: '',
      clientState: {
        mutations: [],
        queries: [
          { queryKey: ['polls', 'c1'], queryHash: 'h', state: { data: qc.getQueryData(['polls', 'c1']) } } as never,
        ],
      },
    };
    await buildPersistOptions().persister.persistClient(client);
    await vi.advanceTimersByTimeAsync(2000);
    const stored = window.localStorage.getItem('festie-rq-cache') ?? '';
    expect(stored).toContain('"old"');
    expect(stored).not.toContain(placeholder.id);
    dropInFlightRow(qc, 'polls', 'c1', placeholder.id);
  });
});

describe('manageSavedCrewData', () => {
  const MINUTE = 60 * 1000;
  let qc: QueryClient;
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    useCrewStore.setState({ crews: [{ id: 'c1' }, { id: 'c2' }] as never, activeCrew: { id: 'c1' } as never });
    qc = new QueryClient({ defaultOptions: { queries: { gcTime: 10 * MINUTE } } });
    stop = manageSavedCrewData(qc);
  });

  afterEach(() => {
    stop();
    qc.clear();
    useCrewStore.setState({ crews: [], activeCrew: null });
    vi.useRealTimers();
  });

  it('keeps a persisted list without a reader for 24 hours, and any other query for 10 minutes', () => {
    qc.setQueryData(['meeting-points', 'c1'], [{ id: 'mp1' }]);
    qc.setQueryData(['meeting-points-past', 'c1'], [{ id: 'mp0' }]);
    vi.advanceTimersByTime(11 * MINUTE);
    expect(qc.getQueryData(['meeting-points', 'c1'])).toEqual([{ id: 'mp1' }]);
    expect(qc.getQueryData(['meeting-points-past', 'c1'])).toBeUndefined();
    vi.advanceTimersByTime(24 * 60 * MINUTE);
    expect(qc.getQueryData(['meeting-points', 'c1'])).toBeUndefined();
  });

  it.each([
    ['the user leaves it or is removed', () => useCrewStore.getState().forgetCrew('c1')],
    ['a crew list reload no longer has it', () => useCrewStore.setState({ crews: [{ id: 'c2' }] as never, activeCrew: null })],
  ])('drops the saved rows of a crew once %s, and keeps the other crew', (_label, lose) => {
    const unsubscribe = persistQueryClientSubscribe({ queryClient: qc, ...buildPersistOptions() });
    qc.setQueryData(['expenses', 'c1'], [{ id: 'mine' }]);
    qc.setQueryData(['crew-activity', 'c1', 'pages'], { pages: [], pageParams: [] });
    qc.setQueryData(['expenses', 'c2'], [{ id: 'other' }]);
    vi.advanceTimersByTime(2000);
    expect(localStorage.getItem('festie-rq-cache')).toContain('mine');

    lose();
    expect(qc.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([['expenses', 'c2']]);
    vi.advanceTimersByTime(2000);
    expect(localStorage.getItem('festie-rq-cache')).not.toContain('mine');
    expect(localStorage.getItem('festie-rq-cache')).toContain('other');
    unsubscribe();
  });

  it('keeps the rows of a crew when another crew is opened', () => {
    qc.setQueryData(['expenses', 'c1'], [{ id: 'mine' }]);
    useCrewStore.setState({ activeCrew: null });
    useCrewStore.setState({ activeCrew: { id: 'c2' } as never });
    expect(qc.getQueryData(['expenses', 'c1'])).toEqual([{ id: 'mine' }]);
  });

  describe('when the crew store loads meeting points', () => {
    const key = ['meeting-points', 'c1'];
    const point = (id: string, extra = {}) => ({ id, crew_id: 'c1', ...extra });
    const load = async (rows: unknown[]) => {
      vi.spyOn(api, 'get').mockResolvedValue({ meetingPoints: rows } as never);
      await useCrewStore.getState().loadMeetingPoints('c1');
    };

    afterEach(() => {
      vi.restoreAllMocks();
      useCrewStore.setState(emptyCrewData());
      useUIStore.setState({ pendingSync: 0 });
    });

    it.each([
      ['newer rows', [point('new'), point('old')]],
      ['an empty list', []],
    ])('puts %s into a saved list nobody reads, still due for a refetch', async (_label, rows) => {
      qc.setQueryData(key, [point('old')]);
      await load(rows);
      expect(qc.getQueryData(key)).toEqual(rows);
      expect(qc.getQueryState(key)!.dataUpdatedAt).toBe(0);
    });

    it('keeps the age of a saved list that already holds the same rows', async () => {
      qc.setQueryData(key, [point('old')]);
      const { dataUpdatedAt } = qc.getQueryState(key)!;
      await load([point('old')]);
      expect(qc.getQueryState(key)!.dataUpdatedAt).toBe(dataUpdatedAt);
    });

    it('leaves a list on screen to its own refetch', async () => {
      qc.setQueryData(key, [point('old')]);
      const unsubscribe = new QueryObserver(qc, { queryKey: key, enabled: false }).subscribe(() => {});
      await load([point('new')]);
      expect(qc.getQueryData(key)).toEqual([point('old')]);
      unsubscribe();
    });

    it('keeps a row that is not sent yet until the queue is empty', async () => {
      qc.setQueryData(key, [point('queued', { _optimistic: true })]);
      useUIStore.setState({ pendingSync: 1 });
      await load([point('new')]);
      expect(qc.getQueryData(key)).toEqual([point('queued', { _optimistic: true })]);
      useUIStore.setState({ pendingSync: 0 });
      await load([point('new')]);
      expect(qc.getQueryData(key)).toEqual([point('new')]);
    });

    it.each([
      ['never loaded', 'idle', []],
      ['loaded a shorter list earlier', 'loaded', [point('m1')]],
    ] as const)('keeps the full saved list when a store that %s only edits its rows', async (_label, status, rows) => {
      useCrewStore.setState((s) => ({
        meetingPoints: [...rows] as never,
        sectionStatus: { ...s.sectionStatus, meetingPoints: status },
      }));
      const saved = [point('m1'), point('m2')];
      qc.setQueryData(key, saved);

      vi.spyOn(api, 'put').mockResolvedValue({ meetingPoint: point('m1', { coming: ['u1'] }) } as never);
      await useCrewStore.getState().setMeetingPointComing('c1', 'm1', 'u1', true);
      expect(qc.getQueryData(key)).toEqual(saved);

      useCrewStore.getState().applyMeetingPointRemoval('m1');
      expect(qc.getQueryData(key)).toEqual(saved);

      useCrewStore.getState().applyMeetingPointUpsert(point('new') as never);
      expect(qc.getQueryData(key)).toEqual(saved);
    });

    it('ignores rows of another crew', () => {
      qc.setQueryData(key, [point('old')]);
      useCrewStore.setState({ meetingPoints: [{ id: 'x', crew_id: 'c2' }] as never });
      expect(qc.getQueryData(key)).toEqual([point('old')]);
    });
  });
});
