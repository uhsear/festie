import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchPastMeetingPoints, updateMeetingPoint } from './meetingPoints';
import { api } from './api';

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  api: { get: vi.fn(), put: vi.fn() },
}));

describe('updateMeetingPoint', () => {
  it('gives each edit its own queue id, because the body holds only the changed fields', async () => {
    vi.mocked(api.put).mockResolvedValue({});
    await updateMeetingPoint('c1', 'm1', { meetAt: '2026-07-01T20:00:00Z' });
    await updateMeetingPoint('c1', 'm1', { label: 'Gate B' });
    const ids = vi.mocked(api.put).mock.calls.map(([, , options]) => options?.clientId);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^PUT:\/crews\/c1\/meeting-points\/m1:.+/);
  });
});

describe('fetchPastMeetingPoints', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it('gets the encoded past route and unwraps meetingPoints', async () => {
    const points = [{ id: 'm1' }];
    vi.mocked(api.get).mockResolvedValueOnce({ meetingPoints: points });
    await expect(fetchPastMeetingPoints('a/b')).resolves.toBe(points);
    expect(api.get).toHaveBeenCalledWith('/crews/a%2Fb/meeting-points/past');
  });

  it('returns an empty list when the response is empty', async () => {
    vi.mocked(api.get).mockResolvedValueOnce(undefined);
    await expect(fetchPastMeetingPoints('c')).resolves.toEqual([]);
    vi.mocked(api.get).mockResolvedValueOnce({});
    await expect(fetchPastMeetingPoints('c')).resolves.toEqual([]);
  });
});
