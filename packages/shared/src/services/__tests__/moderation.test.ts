import { describe, it, expect, expectTypeOf, beforeEach, vi } from 'vitest';

vi.mock('../api', () => ({ api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

import { api } from '../api';
import { useCrewStore } from '../../stores/crewStore';
import { useLiveLocationStore } from '../../stores/liveLocationStore';
import { useModerationStore } from '../../stores/moderationStore';
import { blockUser, reportUser, unblockUser } from '../moderation';
import { fetchAdminReports, resolveAdminReport } from '../adminReports';
import type { BlockedUser, ReportReason } from '../../types/moderation';
import { REPORT_REASONS } from '../../types/moderation';

const mockApi = api as unknown as Record<'get' | 'post' | 'delete', ReturnType<typeof vi.fn>>;

describe('moderation service', () => {
  const loaders = {
    loadStatuses: vi.fn(),
    loadActivity: vi.fn(),
    loadPolls: vi.fn(),
    loadRides: vi.fn(),
    loadPacking: vi.fn(),
  };

  beforeEach(() => {
    Object.values(mockApi).forEach((m) => m.mockReset());
    for (const fn of Object.values(loaders)) fn.mockReset().mockResolvedValue(undefined);
    useCrewStore.setState(loaders as never);
    useModerationStore.setState({ blockedUserIds: [], loaded: false });
  });

  it('reportUser posts the body with trimmed details', async () => {
    mockApi.post.mockResolvedValue({ id: 'r1' });
    await expect(
      reportUser({ reportedUserId: 'u2', crewId: 'c1', reason: 'spam', details: '  too many  ' }),
    ).resolves.toEqual({ id: 'r1' });
    expect(mockApi.post).toHaveBeenCalledWith('/moderation/reports', {
      reportedUserId: 'u2',
      crewId: 'c1',
      reason: 'spam',
      details: 'too many',
    });
  });

  it('blockUser records the block, drops the live peer and reloads the crew lists', async () => {
    mockApi.post.mockResolvedValue({ blocked: true });
    const removePeer = vi.fn();
    useLiveLocationStore.setState({ removePeer } as never);
    await blockUser('u2', 'c1');
    expect(mockApi.post).toHaveBeenCalledWith('/moderation/blocks', { userId: 'u2' });
    expect(useModerationStore.getState().isBlocked('u2')).toBe(true);
    expect(removePeer).toHaveBeenCalledWith('u2');
    for (const fn of Object.values(loaders)) expect(fn).toHaveBeenCalledWith('c1');
  });

  it('a failed block leaves state unchanged and reloads nothing', async () => {
    mockApi.post.mockRejectedValue(new Error('offline'));
    await expect(blockUser('u2', 'c1')).rejects.toThrow('offline');
    expect(useModerationStore.getState().isBlocked('u2')).toBe(false);
    expect(loaders.loadStatuses).not.toHaveBeenCalled();
  });

  it('unblockUser removes the block and reloads the lists', async () => {
    useModerationStore.setState({ blockedUserIds: ['u2', 'u3'] });
    mockApi.delete.mockResolvedValue({ blocked: false });
    await unblockUser('u2', 'c1');
    expect(mockApi.delete).toHaveBeenCalledWith('/moderation/blocks/u2');
    expect(useModerationStore.getState().blockedUserIds).toEqual(['u3']);
    expect(loaders.loadPolls).toHaveBeenCalledWith('c1');
  });

  it('the request and response types come from the generated OpenAPI types', () => {
    expectTypeOf(reportUser).returns.resolves.toEqualTypeOf<{ id: string }>();
    expectTypeOf<BlockedUser>().toEqualTypeOf<{ userId: string; username: string; name: string | null; createdAt: string }>();
    expectTypeOf<ReportReason>().toEqualTypeOf<(typeof REPORT_REASONS)[number]>();
    expect(REPORT_REASONS).toContain('safety');
  });

  it('the block list load reads the generated response shape', async () => {
    mockApi.get.mockResolvedValue({ blocks: [{ userId: 'u9', username: 'z', name: null, createdAt: '2026-11-28T00:00:00.000Z' }] });
    const { useAuthStore } = await import('../../stores/authStore');
    useAuthStore.setState({ user: { id: 'me' } } as never);
    await useModerationStore.getState().load();
    expect(useModerationStore.getState().blockedUserIds).toEqual(['u9']);
  });

  it('admin report calls build the right paths', async () => {
    mockApi.get.mockResolvedValue({ items: [], nextCursor: null });
    await fetchAdminReports('open', 'cur', 20);
    expect(mockApi.get).toHaveBeenCalledWith('/admin/reports?status=open&limit=20&cursor=cur');
    mockApi.post.mockResolvedValue({ id: 'a/b', status: 'actioned' });
    await resolveAdminReport('a/b', 'actioned', 'done');
    expect(mockApi.post).toHaveBeenCalledWith('/admin/reports/a%2Fb/resolve', { status: 'actioned', note: 'done' });
  });
});
