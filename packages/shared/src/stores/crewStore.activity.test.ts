import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useCrewStore } from './crewStore';
import { api } from '../services/api';

vi.mock('../services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const row = (id: string, at: string, detail = 'x') => ({ id, created_at: at, detail });
const page = () => [row('a2', '2026-01-02T00:00:00Z'), row('a1', '2026-01-01T00:00:00Z')];

describe('loadActivity reference stability', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCrewStore.setState({ activity: [], activityNextCursor: null });
  });

  it('keeps the same array when a refresh returns the same entries', async () => {
    vi.mocked(api.get).mockResolvedValue({ items: page(), nextCursor: null });
    await useCrewStore.getState().loadActivity('crew-1');
    const first = useCrewStore.getState().activity;
    await useCrewStore.getState().loadActivity('crew-1');
    expect(useCrewStore.getState().activity).toBe(first);
  });

  it('gives a new array when an entry is added', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ items: page(), nextCursor: null });
    await useCrewStore.getState().loadActivity('crew-1');
    const first = useCrewStore.getState().activity;
    vi.mocked(api.get).mockResolvedValueOnce({ items: [row('a3', '2026-01-03T00:00:00Z'), ...page()], nextCursor: null });
    await useCrewStore.getState().loadActivity('crew-1');
    expect(useCrewStore.getState().activity).not.toBe(first);
    expect(useCrewStore.getState().activity.map((a) => a.id)).toEqual(['a3', 'a2', 'a1']);
  });

  it('gives a new array when an entry changes in place', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ items: page(), nextCursor: null });
    await useCrewStore.getState().loadActivity('crew-1');
    const first = useCrewStore.getState().activity;
    const edited = page();
    edited[0] = row('a2', '2026-01-02T00:00:00Z', 'changed');
    vi.mocked(api.get).mockResolvedValueOnce({ items: edited, nextCursor: null });
    await useCrewStore.getState().loadActivity('crew-1');
    expect(useCrewStore.getState().activity).not.toBe(first);
    expect(useCrewStore.getState().activity[0]!.detail).toBe('changed');
  });
});
