import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

import { api } from '../services/api';
import { useAuthStore } from './authStore';
import { useModerationStore } from './moderationStore';

const mockApi = api as unknown as Record<'get' | 'post' | 'delete', ReturnType<typeof vi.fn>>;

describe('moderationStore', () => {
  beforeEach(() => {
    useModerationStore.setState({ blockedUserIds: [], blockedUsers: [], loaded: false });
    useAuthStore.setState({ user: null });
    Object.values(mockApi).forEach((m) => m.mockReset());
  });

  it('load is a no-op for guests', async () => {
    await useModerationStore.getState().load();
    expect(mockApi.get).not.toHaveBeenCalled();
  });

  it('load reads the blocked ids and shares one request between concurrent calls', async () => {
    useAuthStore.setState({ user: { id: 'u1' } as never });
    mockApi.get.mockResolvedValue({ blocks: [{ userId: 'u2' }, { userId: 'u3' }] });
    await Promise.all([1, 2, 3].map(() => useModerationStore.getState().load()));
    expect(mockApi.get).toHaveBeenCalledTimes(1);
    expect(mockApi.get).toHaveBeenCalledWith('/moderation/blocks');
    expect(useModerationStore.getState().isBlocked('u3')).toBe(true);
    expect(useModerationStore.getState().loaded).toBe(true);
  });

  it('ignores a response that lands after sign-out', async () => {
    useAuthStore.setState({ user: { id: 'u1' } as never });
    let resolve!: (v: unknown) => void;
    mockApi.get.mockReturnValue(new Promise((r) => (resolve = r)));
    const pending = useModerationStore.getState().load();
    useAuthStore.setState({ user: null });
    resolve({ blocks: [{ userId: 'u2' }] });
    await pending;
    expect(useModerationStore.getState().blockedUserIds).toEqual([]);
  });

  it('block and unblock update the list only after the server answers', async () => {
    mockApi.post.mockResolvedValue({ blocked: true });
    await useModerationStore.getState().block('u2');
    await useModerationStore.getState().block('u2');
    expect(useModerationStore.getState().blockedUserIds).toEqual(['u2']);
    mockApi.delete.mockResolvedValue({ blocked: false });
    await useModerationStore.getState().unblock('u2');
    expect(mockApi.delete).toHaveBeenCalledWith('/moderation/blocks/u2');
    expect(useModerationStore.getState().blockedUserIds).toEqual([]);
  });

  it('a failed write throws and leaves the list unchanged', async () => {
    mockApi.post.mockRejectedValue(new Error('offline'));
    await expect(useModerationStore.getState().block('u2')).rejects.toThrow('offline');
    expect(useModerationStore.getState().blockedUserIds).toEqual([]);
  });

  it('load keeps the display names and unblock removes the person from the list', async () => {
    useAuthStore.setState({ user: { id: 'u1' } as never });
    const bob = { userId: 'u2', username: 'bob', name: 'Bob B', createdAt: '2026-11-26T00:00:00.000Z' };
    mockApi.get.mockResolvedValue({ blocks: [bob] });
    await useModerationStore.getState().load();
    expect(useModerationStore.getState().blockedUsers).toEqual([bob]);
    mockApi.delete.mockResolvedValue({ blocked: false });
    await useModerationStore.getState().unblock('u2');
    expect(useModerationStore.getState().blockedUsers).toEqual([]);
  });

  it('isBlocked is false for a missing id', () => {
    useModerationStore.setState({ blockedUserIds: ['u2'] });
    expect(useModerationStore.getState().isBlocked(undefined)).toBe(false);
    expect(useModerationStore.getState().isBlocked(null)).toBe(false);
  });
  it('a load that started before a block cannot undo it, and reads again', async () => {
    useAuthStore.setState({ user: { id: 'u1' } as never });
    let resolveFirst!: (v: unknown) => void;
    mockApi.get
      .mockReturnValueOnce(new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce({ blocks: [{ userId: 'u2' }] });
    mockApi.post.mockResolvedValue({});
    const pending = useModerationStore.getState().load();
    await useModerationStore.getState().block('u2');
    resolveFirst({ blocks: [] });
    await pending;
    expect(useModerationStore.getState().isBlocked('u2')).toBe(true);
    await vi.waitFor(() => expect(mockApi.get).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(useModerationStore.getState().isBlocked('u2')).toBe(true));
  });
});
