import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  api: { get: vi.fn(), getEnvelope: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { api, ApiClientError } from '../api';
import { markCaught } from '../caught';
import { rateSet } from '../ratings';
import { useAuthStore } from '../../stores/authStore';
import { useFestivalDataStore } from '../../stores/festivalDataStore';

const notFound = () => new ApiClientError('Set not found', 404);

/** A server with one public set, 's1' of 'f1', that refuses a mark or a rating of a person who has not joined, as the real one. */
let joined: boolean;
let calls: string[];

beforeEach(() => {
  joined = false;
  calls = [];
  useAuthStore.setState({ user: { id: 'u1' } } as never);
  useFestivalDataStore.setState({ currentFestivalId: 'f2', currentProfile: null } as never);
  const write = async (path: string) => {
    calls.push(path);
    if (!joined || !path.includes('/s1')) throw notFound();
    return { ok: true };
  };
  vi.mocked(api.put).mockImplementation(write as never);
  vi.mocked(api.get).mockImplementation((async (path: string) => {
    calls.push(path);
    if (path === '/festivals/locate-set/s1') return { festivalId: 'f1' };
    throw notFound();
  }) as never);
  vi.mocked(api.getEnvelope).mockResolvedValue({ data: [], meta: {} } as never);
  vi.mocked(api.post).mockImplementation((async (path: string, body: { festivalId?: string }) => {
    if (path !== '/profiles') return write(path);
    calls.push(`join ${body.festivalId}`);
    joined = true;
    return { id: 'p1' };
  }) as never);
});

describe('the first mark or rating at a festival a person never joined', () => {
  it('joins the festival of the set and saves the mark', async () => {
    await expect(markCaught('s1', true, 'u1')).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['/ratings/s1/caught', '/festivals/locate-set/s1', 'join f1', '/ratings/s1/caught']);
  });

  it('does the same for a rating, and joins once when both come together', async () => {
    await Promise.all([rateSet('s1', 5), markCaught('s1', true, 'u1')]);
    expect(calls.filter((c) => c === 'join f1')).toHaveLength(1);
    expect(calls.filter((c) => c === '/ratings/s1')).toHaveLength(2);
  });

  it('asks for nothing more once the person has joined', async () => {
    joined = true;
    await markCaught('s1', true, 'u1');
    expect(calls).toEqual(['/ratings/s1/caught']);
  });

  it('joins nothing and says so for a set the person may not see', async () => {
    await expect(markCaught('hidden', true, 'u1')).rejects.toMatchObject({ status: 404 });
    expect(calls).toEqual(['/ratings/hidden/caught', '/festivals/locate-set/hidden']);
  });

  it('leaves every other refusal alone', async () => {
    vi.mocked(api.put).mockRejectedValue(new ApiClientError('This festival is archived', 409));
    await expect(markCaught('s1', true, 'u1')).rejects.toMatchObject({ status: 409 });
    expect(calls).toEqual([]);
  });
});
