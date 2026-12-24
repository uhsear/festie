import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRatingsCache, clearSetRating, fetchFestivalRatings, lastKnownRating, rateSet } from '../ratings';
import { clearQueue, dismissFailed, drainQueue, enqueueMutation } from '../offlineQueue';
import { OFFLINE_QUEUE_KEY } from '../offlineQueueKeys';
import { registerOfflineQueue } from '../offlineQueueRegistry';
import { configureStorage, getStorage } from '../../platform/storage';
import { useUIStore } from '../../stores/uiStore';

// The real api and phone queue run here; only fetch is a stand-in for the server.
type Row = { setId: string; rating: number; note?: string | null };
let server: Map<string, Row>;
let online: boolean;
/** When set, every write is answered with this status. */
let refuse: number | null;

const answer = (status: number, data: unknown) =>
  ({ ok: status < 400, status, statusText: 'x', headers: { get: () => null }, json: async () => ({ data, error: status < 400 ? null : { message: 'no' } }) }) as unknown as Response;

async function respond(url: string, init: RequestInit): Promise<Response> {
  if (!online) throw new TypeError('Network request failed');
  if (init.method === 'GET') return answer(200, { ratings: [...server.values()].filter((r) => !r.setId.startsWith('other')) });
  if (refuse) return answer(refuse, null);
  const setId = url.split('/').pop()!;
  if (init.method === 'DELETE') server.delete(setId);
  else server.set(setId, { ...server.get(setId), setId, ...JSON.parse(init.body as string) });
  return answer(200, { ok: true });
}

function goOffline() {
  online = false;
  useUIStore.setState({ offlineMode: true });
}

/** Back online, before the queue has drained. */
function goOnline() {
  online = true;
  useUIStore.setState({ offlineMode: false });
}

/** What the set sheet shows when it opens. */
async function open(setId = 's1') {
  await fetchFestivalRatings('f1').catch(() => {});
  const { rating, note } = lastKnownRating(setId);
  return [rating, note || null];
}

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(respond));
  server = new Map([['s1', { setId: 's1', rating: 3, note: 'old memory' }]]);
  refuse = null;
  goOnline();
  useUIStore.setState({ failedSync: [] });
  await clearQueue();
  clearRatingsCache();
});
afterEach(() => vi.unstubAllGlobals());

describe('the rating a set sheet shows when it is reopened', () => {
  it('is the one last read, when the next read fails', async () => {
    expect(await open()).toEqual([3, 'old memory']);
    goOffline();
    expect(await open()).toEqual([3, 'old memory']);
    expect(await open('never-rated')).toEqual([null, null]);
  });

  it('is a rating, a changed one, a memory and a clear made online', async () => {
    const reopenOffline = async () => {
      goOffline();
      const shown = await open();
      goOnline();
      return shown;
    };
    await open();
    await rateSet('s1', 4);
    expect(await reopenOffline()).toEqual([4, 'old memory']);
    await rateSet('s1', 4, 'new memory');
    expect(await reopenOffline()).toEqual([4, 'new memory']);
    await clearSetRating('s1');
    expect(await reopenOffline()).toEqual([null, null]);
    await rateSet('s1', 2);
    expect(await reopenOffline()).toEqual([2, null]);
  });

  it('is a rating, a changed one, a memory and a clear that wait in the queue', async () => {
    await open();
    goOffline();
    await rateSet('s1', 4);
    expect(await open()).toEqual([4, 'old memory']);
    await rateSet('s1', 5);
    expect(await open()).toEqual([5, 'old memory']);
    await rateSet('s1', 5, 'new memory');
    expect(await open()).toEqual([5, 'new memory']);
    await clearSetRating('s1');
    expect(await open()).toEqual([null, null]);
    await rateSet('s1', 1);
    expect(await open()).toEqual([1, null]);
  });

  it('is the queued write, when a read succeeds before the queue has drained', async () => {
    await open();
    goOffline();
    await rateSet('s1', 5);
    goOnline();
    expect(await open()).toEqual([5, 'old memory']);
    goOffline();
    await clearSetRating('s1');
    goOnline();
    expect(await open()).toEqual([null, null]);
  });

  it('is the online write that replaces a queued one', async () => {
    await open();
    goOffline();
    await rateSet('s1', 5);
    goOnline();
    // The queue keeps an edit made in the same millisecond as the online write or later.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await clearSetRating('s1');
    goOffline();
    expect(await open()).toEqual([null, null]);
  });

  it('is the queued write after an app restart', async () => {
    await enqueueMutation({ clientId: 'rate-s1', method: 'POST', url: '/ratings/s1', body: { rating: 5 } });
    expect(await open()).toEqual([5, 'old memory']);
    goOffline();
    clearRatingsCache();
    expect(await open()).toEqual([5, null]);
  });

  it('is the sent write, when the queue drained and the next read fails', async () => {
    await open();
    goOffline();
    await rateSet('s1', 5);
    goOnline();
    await drainQueue();
    goOffline();
    expect(await open()).toEqual([5, 'old memory']);
  });

  it('is the sent write, when the queue drains while an older read is on its way', async () => {
    await open();
    goOffline();
    await rateSet('s1', 5);
    goOnline();
    let release!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const read = open();
    await vi.waitFor(() => expect(release).toBeDefined());
    await drainQueue();
    release(answer(200, { ratings: [{ setId: 's1', rating: 3, note: 'old memory' }] }));
    expect(await read).toEqual([5, 'old memory']);
  });

  it('is the online write, when an older read arrives after it', async () => {
    let release!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const read = open();
    await vi.waitFor(() => expect(release).toBeDefined());
    await rateSet('s1', 5);
    release(answer(200, { ratings: [{ setId: 's1', rating: 3, note: null }] }));
    expect(await read).toEqual([5, null]);
  });

  it('is the server value, when another device changed or cleared it after the queue drained', async () => {
    await open();
    goOffline();
    await rateSet('s1', 5);
    await rateSet('s2', 4);
    goOnline();
    await drainQueue();
    server.set('s1', { setId: 's1', rating: 1, note: null });
    server.delete('s2');
    expect(await open('s1')).toEqual([1, null]);
    goOffline();
    expect(await open('s1')).toEqual([1, null]);
    expect(await open('s2')).toEqual([null, null]);
  });

  it('keeps the ratings of another festival when this one is read', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(answer(200, { ratings: [{ setId: 'other-1', rating: 2, note: null }] }));
    await fetchFestivalRatings('f2');
    await rateSet('other-1', 4);
    await open();
    goOffline();
    expect(await open('other-1')).toEqual([4, null]);
  });

  it('is the later answer, when two reads overlap', async () => {
    const release: ((r: Response) => void)[] = [];
    const wait = () => new Promise<Response>((resolve) => void release.push(resolve));
    vi.mocked(fetch).mockImplementationOnce(wait).mockImplementationOnce(wait);
    const reads = [open(), open()];
    await vi.waitFor(() => expect(release).toHaveLength(2));
    release[0]!(answer(200, { ratings: [{ setId: 's1', rating: 3, note: 'old memory' }, { setId: 's2', rating: 4 }] }));
    await reads[0];
    release[1]!(answer(200, { ratings: [{ setId: 's1', rating: 1, note: null }] }));
    await reads[1];
    goOffline();
    expect(await open('s1')).toEqual([1, null]);
    expect(await open('s2')).toEqual([null, null]);
  });

  it('keeps an online rating of a festival that was never read', async () => {
    await rateSet('other-1', 4, 'loud', 'f2');
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0]![1]!.body as string)).toEqual({ rating: 4, note: 'loud' });
    await open();
    expect(lastKnownRating('other-1')).toMatchObject({ rating: 4, note: 'loud' });
  });

  it('keeps a queued rating of a festival that was never read, after it is sent', async () => {
    goOffline();
    await rateSet('other-1', 4, undefined, 'f2');
    await open();
    goOnline();
    await drainQueue();
    await open();
    await open();
    expect(lastKnownRating('other-1').rating).toBe(4);
  });

  it('forgets a rating without a festival when a read does not list it', async () => {
    await rateSet('other-1', 4);
    await open();
    expect(lastKnownRating('other-1').rating).toBeNull();
  });
});

describe('a refused rating is not remembered', () => {
  it('online', async () => {
    await open();
    refuse = 400;
    await expect(rateSet('s1', 5)).rejects.toThrow();
    await expect(clearSetRating('s1')).rejects.toThrow();
    goOffline();
    expect(await open()).toEqual([3, 'old memory']);
  });

  it.each([
    ['rating', () => rateSet('s1', 5, 'refused')],
    ['clear', () => clearSetRating('s1')],
  ])('a queued %s, also after the failed row is dismissed', async (_name, write) => {
    await open();
    goOffline();
    await write();
    goOnline();
    refuse = 400;
    await drainQueue();
    expect(useUIStore.getState().failedSync).toHaveLength(1);
    goOffline();
    expect(await open()).toEqual([3, 'old memory']);
    await dismissFailed('rate-s1');
    expect(await open()).toEqual([3, 'old memory']);
  });
});

it('a write queued before a restart and refused after it is not remembered', async () => {
  vi.resetModules();
  const [ratings, queue] = [await import('../ratings'), await import('../offlineQueue')];
  await queue.enqueueMutation({ clientId: 'rate-s1', method: 'POST', url: '/ratings/s1', body: { rating: 5 } });
  await ratings.fetchFestivalRatings('f1');
  expect(ratings.lastKnownRating('s1').rating).toBe(5);
  refuse = 400;
  await queue.drainQueue();
  expect(ratings.lastKnownRating('s1')).toMatchObject({ rating: 3, note: 'old memory' });
});

describe('sign-out', () => {
  it('forgets the ratings of the account', async () => {
    await open();
    goOffline();
    await rateSet('s2', 4);
    await clearQueue();
    clearRatingsCache();
    expect(await open('s1')).toEqual([null, null]);
    expect(await open('s2')).toEqual([null, null]);
  });

  it.each([
    ['rating', () => rateSet('s1', 5)],
    ['read', () => fetchFestivalRatings('f1')],
  ])('ignores a %s that finishes after it', async (_name, call) => {
    let release!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const late = call();
    await vi.waitFor(() => expect(release).toBeDefined());
    clearRatingsCache();
    release(answer(200, { ratings: [{ setId: 's1', rating: 3, note: 'old memory' }] }));
    await late;
    expect(lastKnownRating('s1').rating).toBeNull();
  });
});

it('leaves the web read alone: a failed one rejects, and the server list comes back as sent', async () => {
  const unregister = registerOfflineQueue({
    queueMutation: async () => 'id',
    processQueue: async () => {},
    discard: async () => [],
    rewrite: async () => [],
  });
  const getItem = vi.fn((_key: string): string | null => null);
  const storage = getStorage();
  configureStorage({ getItem, setItem: () => {}, removeItem: () => {} });
  try {
    goOffline();
    await rateSet('s1', 5);
    await expect(fetchFestivalRatings('f1')).rejects.toThrow('Network request failed');
    goOnline();
    expect(await fetchFestivalRatings('f1')).toEqual([{ setId: 's1', rating: 3, note: 'old memory' }]);
    expect(getItem).not.toHaveBeenCalledWith(OFFLINE_QUEUE_KEY);
  } finally {
    configureStorage(storage);
    unregister();
  }
});
