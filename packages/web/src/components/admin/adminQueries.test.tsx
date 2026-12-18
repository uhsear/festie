import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createTestQueryClient, queryClientWrapper } from '../../test-utils';
import { useOpenReportCount, useOpenReports } from './adminQueries';

const fetchAdminReports = vi.fn();
vi.mock('@festie/shared/services/adminReports', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchAdminReports: (...a: unknown[]) => fetchAdminReports(...a),
}));

describe('open reports', () => {
  it('the badge count and the Find list share one request and one cache entry', async () => {
    fetchAdminReports.mockResolvedValue({ items: [{ id: 'r1' }, { id: 'r2' }], nextCursor: 'more' });
    const client = createTestQueryClient({ queries: { retry: false } });
    const wrapper = queryClientWrapper(client);
    const count = renderHook(() => useOpenReportCount(true), { wrapper });
    const list = renderHook(() => useOpenReports(true), { wrapper });
    await waitFor(() => expect(list.result.current.data?.items).toHaveLength(2));
    await waitFor(() => expect(count.result.current.data).toEqual({ count: 2, more: true }));
    expect(fetchAdminReports).toHaveBeenCalledTimes(1);
    expect(client.getQueryCache().findAll({ queryKey: ['admin', 'reports'] })).toHaveLength(1);
  });

  it('a decision on the Reports tab refreshes the Find list too, since both sit under the key it invalidates', async () => {
    fetchAdminReports.mockResolvedValue({ items: [{ id: 'r1' }], nextCursor: null });
    const client = createTestQueryClient({ queries: { retry: false } });
    const list = renderHook(() => useOpenReports(true), { wrapper: queryClientWrapper(client) });
    await waitFor(() => expect(list.result.current.data?.items).toHaveLength(1));
    fetchAdminReports.mockResolvedValue({ items: [], nextCursor: null });
    await client.invalidateQueries({ queryKey: ['admin', 'reports'] });
    await waitFor(() => expect(list.result.current.data?.items).toHaveLength(0));
  });

  it('does not ask until it is enabled', async () => {
    fetchAdminReports.mockClear();
    const client = createTestQueryClient({ queries: { retry: false } });
    renderHook(() => useOpenReports(false), { wrapper: queryClientWrapper(client) });
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchAdminReports).not.toHaveBeenCalled();
  });
});
