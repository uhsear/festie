import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

import { api } from '../services/api';
import { useInboxStore, selectInboxUnread, type InboxItem } from './inboxStore';

const mockApi = api as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };

const item = (id: string, createdAt: string): InboxItem => ({ id, type: 't', title: id, body: 'b', createdAt, data: {} });

describe('inboxStore', () => {
  // The first load of a session answers one repeat call made within a few seconds; tests that want a real second
  // request move the clock past that window first.
  const later = () => vi.setSystemTime(Date.now() + 6000);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    useInboxStore.setState({ items: [], seenAt: null, loaded: false, loading: false, error: null });
    mockApi.get.mockReset();
    mockApi.post.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears the last error when a retry starts, so no error shows beside the loading state', async () => {
    useInboxStore.setState({ error: 'boom' });
    let release!: (v: InboxItem[]) => void;
    mockApi.get.mockReturnValue(new Promise<InboxItem[]>((r) => (release = r)));
    const pending = useInboxStore.getState().load();
    expect(useInboxStore.getState()).toMatchObject({ loading: true, error: null });
    release([]);
    await pending;
  });

  it('first load marks everything seen', async () => {
    mockApi.get.mockResolvedValue([item('b', '2026-01-02T00:00:00Z'), item('a', '2026-01-01T00:00:00Z')]);
    await useInboxStore.getState().load();
    const s = useInboxStore.getState();
    expect(mockApi.get).toHaveBeenCalledWith('/notifications/history?limit=50');
    expect(s.seenAt).toBe('2026-01-02T00:00:00Z');
    expect(selectInboxUnread(s)).toBe(0);
  });

  it('a later load with a newer item gives unread 1, and markAllSeen clears it', async () => {
    mockApi.get.mockResolvedValueOnce([item('a', '2026-01-01T00:00:00Z')]);
    await useInboxStore.getState().load();
    mockApi.get.mockResolvedValueOnce([item('b', '2026-01-03T00:00:00Z'), item('a', '2026-01-01T00:00:00Z')]);
    later();
    await useInboxStore.getState().load();
    expect(selectInboxUnread(useInboxStore.getState())).toBe(1);
    mockApi.post.mockResolvedValue({});
    await useInboxStore.getState().markAllSeen();
    expect(mockApi.post).toHaveBeenCalledWith('/notifications/read', {});
    expect(selectInboxUnread(useInboxStore.getState())).toBe(0);
  });

  it('a failed mark-read post still clears unread', async () => {
    useInboxStore.setState({ items: [item('b', '2026-01-03T00:00:00Z')], seenAt: '2026-01-01T00:00:00Z' });
    mockApi.post.mockRejectedValue(new Error('down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await useInboxStore.getState().markAllSeen();
    expect(selectInboxUnread(useInboxStore.getState())).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a failed load sets error and keeps items', async () => {
    useInboxStore.setState({ items: [item('a', '2026-01-01T00:00:00Z')] });
    mockApi.get.mockRejectedValue(new Error('boom'));
    await useInboxStore.getState().load();
    const s = useInboxStore.getState();
    expect(s.error).toBe('boom');
    expect(s.items).toHaveLength(1);
    expect(s.loading).toBe(false);
  });

  it('an empty first load sets seenAt to the epoch, so a later item is unread', async () => {
    mockApi.get.mockResolvedValueOnce([]);
    await useInboxStore.getState().load();
    expect(useInboxStore.getState().seenAt).toBe('1970-01-01T00:00:00.000Z');
    mockApi.get.mockResolvedValueOnce([item('a', '2026-01-01T00:00:00Z')]);
    later();
    await useInboxStore.getState().load();
    expect(selectInboxUnread(useInboxStore.getState())).toBe(1);
  });

  it('a second load during a running load waits for its items', async () => {
    let resolve!: (v: InboxItem[]) => void;
    mockApi.get.mockReturnValueOnce(new Promise<InboxItem[]>((r) => { resolve = r; }));
    const first = useInboxStore.getState().load();
    let secondDone = false;
    const second = useInboxStore.getState().load().then(() => { secondDone = true; });
    await Promise.resolve();
    expect(secondDone).toBe(false);
    resolve([item('a', '2026-01-01T00:00:00Z')]);
    await second;
    expect(useInboxStore.getState().items).toHaveLength(1);
    await first;
    expect(mockApi.get).toHaveBeenCalledTimes(1);
  });

  it('a failed load keeps the earlier items and loaded', async () => {
    mockApi.get.mockResolvedValueOnce([item('a', '2026-01-01T00:00:00Z')]);
    await useInboxStore.getState().load();
    mockApi.get.mockRejectedValueOnce(new Error('boom'));
    later();
    await useInboxStore.getState().load();
    const s = useInboxStore.getState();
    expect(s.items).toHaveLength(1);
    expect(s.loaded).toBe(true);
    expect(s.error).toBe('boom');
  });

  it('persists the loaded items with the seen marker, so an offline cold start has rows to show', async () => {
    mockApi.get.mockResolvedValue([item('a', '2026-01-01T00:00:00Z')]);
    await useInboxStore.getState().load();
    const saved = useInboxStore.persist.getOptions().partialize?.(useInboxStore.getState()) as { items: InboxItem[]; seenAt: string };
    expect(saved.items.map((i) => i.id)).toEqual(['a']);
    expect(saved.seenAt).toBe('2026-01-01T00:00:00Z');
  });

  describe('the first load of a session', () => {
    it('answers the inbox page that loads right after the shell did, once', async () => {
      mockApi.get.mockResolvedValue([item('a', '2026-01-01T00:00:00Z')]);
      await useInboxStore.getState().load();
      await useInboxStore.getState().load();
      expect(mockApi.get).toHaveBeenCalledTimes(1);
      // A push or the tab returning asks the server.
      await useInboxStore.getState().load();
      expect(mockApi.get).toHaveBeenCalledTimes(2);
    });

    it('does not answer a call made after the window', async () => {
      mockApi.get.mockResolvedValue([]);
      await useInboxStore.getState().load();
      later();
      await useInboxStore.getState().load();
      expect(mockApi.get).toHaveBeenCalledTimes(2);
    });

    it('does not answer a failed load', async () => {
      mockApi.get.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([]);
      await useInboxStore.getState().load();
      await useInboxStore.getState().load();
      expect(mockApi.get).toHaveBeenCalledTimes(2);
      expect(useInboxStore.getState().loaded).toBe(true);
    });

    it('does not answer a new account after a logout empties the store', async () => {
      mockApi.get.mockResolvedValue([item('a', '2026-01-01T00:00:00Z')]);
      await useInboxStore.getState().load();
      useInboxStore.setState({ items: [], seenAt: null, loaded: false, loading: false, error: null });
      mockApi.get.mockResolvedValue([item('z', '2026-02-01T00:00:00Z')]);
      await useInboxStore.getState().load();
      expect(mockApi.get).toHaveBeenCalledTimes(2);
      expect(useInboxStore.getState().items.map((i) => i.id)).toEqual(['z']);
    });
  });

  describe('a logout while a load is out', () => {
    const reset = () => useInboxStore.setState({ items: [], seenAt: null, loaded: false, loading: false, error: null });

    it('drops the answer of the account that left', async () => {
      let release!: (v: InboxItem[]) => void;
      mockApi.get.mockReturnValueOnce(new Promise<InboxItem[]>((r) => (release = r)));
      const pending = useInboxStore.getState().load();
      reset();
      release([item('old', '2026-01-01T00:00:00Z')]);
      await pending;
      expect(useInboxStore.getState()).toMatchObject({ items: [], seenAt: null, loaded: false, loading: false });
    });

    it('drops the failure of the account that left', async () => {
      let fail!: (e: Error) => void;
      mockApi.get.mockReturnValueOnce(new Promise<InboxItem[]>((_, r) => (fail = r)));
      const pending = useInboxStore.getState().load();
      reset();
      fail(new Error('boom'));
      await pending;
      expect(useInboxStore.getState().error).toBeNull();
    });

    it('does not hand the old request to the next account, and keeps only the new answer', async () => {
      let release!: (v: InboxItem[]) => void;
      mockApi.get.mockReturnValueOnce(new Promise<InboxItem[]>((r) => (release = r)));
      const old = useInboxStore.getState().load();
      reset();
      mockApi.get.mockResolvedValueOnce([item('new', '2026-02-01T00:00:00Z')]);
      await useInboxStore.getState().load();
      release([item('old', '2026-01-01T00:00:00Z')]);
      await old;
      expect(mockApi.get).toHaveBeenCalledTimes(2);
      expect(useInboxStore.getState().items.map((i) => i.id)).toEqual(['new']);
    });
  });
});
