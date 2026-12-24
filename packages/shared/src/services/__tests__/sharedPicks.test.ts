import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => {
  class ApiClientError extends Error {
    constructor(
      message: string,
      public status: number,
      public code?: string,
    ) {
      super(message);
    }
  }
  return { ApiClientError, getApiBase: () => '/api/v1' };
});

import { ApiClientError } from '../api';
import { sharedPicksJsonUrl, fetchSharedPicks } from '../sharedPicks';

describe('shared picks', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
  });

  const res = (body: unknown, status = 200) => ({
    ok: status < 300,
    status,
    statusText: 'x',
    json: async () => body,
  });
  const payload = {
    username: 'alice',
    festivalName: 'Fest',
    festivalId: 'f1',
    picks: { s1: 'must' },
    festival: { stages: [], days: [{ label: 'Sat', sets: [{ id: 's1', extra: 1 }] }], b2bSeparator: null },
  };

  it('builds the json url', () => {
    expect(sharedPicksJsonUrl('t', 'https://festie.us/api/v1')).toBe('https://festie.us/s/t/json');
    expect(sharedPicksJsonUrl('t', '/api/v1')).toBe('/s/t/json');
    expect(sharedPicksJsonUrl('u/jane', '/api/v1')).toBe('/s/u/jane/json');
    expect(sharedPicksJsonUrl('u/jane doe', '/api/v1')).toBe('/s/u/jane%20doe/json');
  });

  it('returns a valid payload and keeps extra set fields', async () => {
    fetchMock.mockResolvedValue(res({ data: payload, error: null }));
    const r = await fetchSharedPicks('t');
    expect(fetchMock.mock.calls[0]![0]).toBe('/s/t/json');
    expect((r.festival.days[0]!.sets[0] as unknown as { extra: number }).extra).toBe(1);
  });

  it('throws ApiClientError 404 from the error envelope', async () => {
    fetchMock.mockResolvedValue(res({ data: null, error: { message: 'gone', code: 'NOT_FOUND' } }, 404));
    await expect(fetchSharedPicks('t')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'gone' });
    await expect(fetchSharedPicks('t')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('throws INVALID_INPUT for a payload with no picks', async () => {
    const { picks: _picks, ...bad } = payload;
    fetchMock.mockResolvedValue(res({ data: bad, error: null }));
    await expect(fetchSharedPicks('t')).rejects.toMatchObject({ status: 0, code: 'INVALID_INPUT' });
  });
});
