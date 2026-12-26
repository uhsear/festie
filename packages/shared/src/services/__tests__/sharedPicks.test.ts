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

import { z } from 'zod';
import { ApiClientError } from '../api';
import { sharedPicksJsonUrl, fetchSharedPicks } from '../sharedPicks';
import { jsonVariants } from '../../test-fixtures/jsonVariants';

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

  it('accepts, trims and refuses exactly what the zod schema it replaced did', async () => {
    const item = z.looseObject({ id: z.string() });
    const schema = z.object({
      username: z.string(),
      festivalName: z.string(),
      festivalId: z.string(),
      picks: z.record(z.string(), z.enum(['must', 'want-to-see', 'maybe'])),
      festival: z.object({
        stages: z.array(item),
        days: z.array(z.object({ label: z.optional(z.string()), date: z.optional(z.string()), sets: z.array(item) })),
        b2bSeparator: z.optional(z.nullable(z.string())),
      }),
    });
    const full = {
      ...payload,
      festival: { stages: [{ id: 'main', name: 'Main' }], days: [{ label: 'Sat', date: '2027-05-01', sets: [{ id: 's1', artist: 'Björk' }] }], b2bSeparator: 'b2b' },
    };
    const seen = { accepted: 0, refused: 0 };
    for (const json of jsonVariants(full)) {
      const expected = schema.safeParse(JSON.parse(json));
      fetchMock.mockResolvedValue(res({ data: JSON.parse(json), error: null }));
      const actual = await fetchSharedPicks('t').catch((err: ApiClientError) => err);
      if (expected.success) {
        expect(actual, json).toEqual(expected.data);
        // toEqual does not look at a key named __proto__.
        expect(JSON.stringify(actual), json).not.toContain('__proto__');
      } else {
        expect(actual, json).toMatchObject({ code: 'INVALID_INPUT' });
      }
      seen[expected.success ? 'accepted' : 'refused'] += 1;
    }
    expect(seen.accepted).toBeGreaterThan(100);
    expect(seen.refused).toBeGreaterThan(300);
  });

  it('throws INVALID_INPUT for a payload with no picks', async () => {
    const { picks: _picks, ...bad } = payload;
    fetchMock.mockResolvedValue(res({ data: bad, error: null }));
    await expect(fetchSharedPicks('t')).rejects.toMatchObject({ status: 0, code: 'INVALID_INPUT' });
  });
});
