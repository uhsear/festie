import { describe, it, expect, vi, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/react-query-persist-client';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import { buildPersistOptions, dropInFlightRow, insertInFlightRow, settleInFlightRow } from './queryPersist';

type Row = { id: string; type?: string; meet_at?: string | null };
const row = (id: string, extra: Partial<Row> = {}): Row => ({ id, ...extra });
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const ids = (qc: QueryClient, key: string) => (qc.getQueryData<Row[]>([key, 'c1']) ?? []).map((r) => r.id);

describe('in-flight rows in the query cache', () => {
  it('inserts a flagged placeholder at once, first for polls and expenses', () => {
    const qc = newClient();
    qc.setQueryData(['polls', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'polls', 'c1', (id) => row(id));
    expect(isInFlight(placeholder)).toBe(true);
    expect(ids(qc, 'polls')).toEqual([placeholder.id, 'old']);
    dropInFlightRow(qc, 'polls', 'c1', placeholder.id);
  });

  it('inserts a meeting point at the server sort position', () => {
    const qc = newClient();
    qc.setQueryData(['meeting-points', 'c1'], [row('e', { type: 'emergency' }), row('d', { type: 'during' }), row('p', { type: 'post-show' })]);
    const placeholder = insertInFlightRow(qc, 'meeting-points', 'c1', (id) => row(id, { type: 'during' }));
    expect(ids(qc, 'meeting-points')).toEqual(['e', 'd', placeholder.id, 'p']);
    dropInFlightRow(qc, 'meeting-points', 'c1', placeholder.id);
  });

  it('runs withRow in the notification pass that carries the row, so the form closes in the same commit', () => {
    vi.useFakeTimers();
    const qc = newClient();
    qc.setQueryData(['expenses', 'c1'], [row('old')]);
    const seen: string[][] = [];
    const placeholder = insertInFlightRow(
      qc,
      'expenses',
      'c1',
      (id) => row(id),
      () => seen.push(ids(qc, 'expenses')),
    );
    expect(seen).toEqual([]);
    vi.runAllTimers();
    expect(seen).toEqual([[placeholder.id, 'old']]);
    dropInFlightRow(qc, 'expenses', 'c1', placeholder.id);
    vi.useRealTimers();
  });

  it('settles in place under the placeholder key, so the row never remounts', () => {
    const qc = newClient();
    qc.setQueryData(['expenses', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'expenses', 'c1', (id) => row(id));
    settleInFlightRow(qc, 'expenses', 'c1', placeholder.id, row('real'));
    expect(ids(qc, 'expenses')).toEqual(['real', 'old']);
    expect(rowKey(qc.getQueryData<Row[]>(['expenses', 'c1'])![0]!)).toBe(placeholder.id);
  });

  it('removes the placeholder on failure', () => {
    const qc = newClient();
    qc.setQueryData(['polls', 'c1'], [row('old')]);
    const placeholder = insertInFlightRow(qc, 'polls', 'c1', (id) => row(id));
    dropInFlightRow(qc, 'polls', 'c1', placeholder.id);
    expect(ids(qc, 'polls')).toEqual(['old']);
  });

  it('puts the placeholder back when a refetch lands while the POST is open', () => {
    const qc = newClient();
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
    const qc = newClient();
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
