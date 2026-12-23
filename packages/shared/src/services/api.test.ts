import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  api,
  ApiClientError,
  configureApi,
  getApiBase,
  setAuthToken,
  getAuthToken,
  clearAuthToken,
  setOnUnauthorized,
} from './api';
import { classifyReplayFailure } from './errors';
import { useUIStore } from '../stores/uiStore';

// Mock global fetch
const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
    headers: {
      get: (name: string) => headers[name] ?? null,
    },
  };
}

describe('api service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configureApi({ baseUrl: '/api/v1', authMode: 'cookie' });
    clearAuthToken();
    setOnUnauthorized(null as unknown as () => Promise<boolean>);
  });

  describe('unparseable 200 body', () => {
    it.each(['{"data":{', '', '<html>x</html>'])('is a server error, not a network error or queued write: %j', async (text) => {
      mockFetch.mockResolvedValueOnce(new Response(text, { status: 200 }));
      const err = (await api.put('/profiles/abc', { picks: {} }).catch((e: unknown) => e)) as ApiClientError;
      expect(err).toBeInstanceOf(ApiClientError);
      expect(err.isNetworkError).toBeFalsy();
      expect(err.status).toBe(200);
      expect(useUIStore.getState().offlineMode).not.toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('keeps a body-read network failure as a network error', async () => {
      const res = new Response('{}', { status: 200 });
      vi.spyOn(res, 'json').mockRejectedValueOnce(new TypeError('terminated'));
      mockFetch.mockResolvedValueOnce(res);
      const err = (await api.get('/profiles/abc').catch((e: unknown) => e)) as ApiClientError;
      expect(err.isNetworkError).toBe(true);
    });
  });

  describe('configureApi / getApiBase', () => {
    it('defaults to /api/v1', () => {
      expect(getApiBase()).toBe('/api/v1');
    });

    it('updates the base URL', () => {
      configureApi({ baseUrl: 'http://localhost:3000/api' });
      expect(getApiBase()).toBe('http://localhost:3000/api');
    });
  });

  describe('setAuthToken / getAuthToken / clearAuthToken', () => {
    it('starts with null token', () => {
      expect(getAuthToken()).toBeNull();
    });

    it('sets and gets the token', () => {
      setAuthToken('abc123');
      expect(getAuthToken()).toBe('abc123');
    });

    it('clears the token', () => {
      setAuthToken('abc123');
      clearAuthToken();
      expect(getAuthToken()).toBeNull();
    });
  });

  describe('api.get', () => {
    it('hands the 2xx response to onResponse', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ data: { ok: true }, error: null }, 200, { Date: 'x' }));
      const onResponse = vi.fn();
      await api.get('/festivals/f1', { onResponse });
      expect(onResponse).toHaveBeenCalledOnce();
      expect(onResponse.mock.calls[0]![0].headers.get('Date')).toBe('x');
    });

    it('makes a GET request to the correct URL', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: { name: 'test' }, error: null }));
      await api.get('/festivals');
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/v1/festivals',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('returns unwrapped data from envelope response', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: { id: '1', name: 'Fest' }, error: null }));
      const result = await api.get('/festivals/1');
      expect(result).toEqual({ id: '1', name: 'Fest' });
    });

    it('returns body directly when not in envelope format', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ id: '1', name: 'Direct' }));
      const result = await api.get('/festivals/1');
      expect(result).toEqual({ id: '1', name: 'Direct' });
    });

    it('uses same-origin credentials in cookie mode', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ ok: true }));
      await api.get('/test');
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/v1/test',
        expect.objectContaining({ credentials: 'same-origin' }),
      );
    });

    it('does not add X-Festie-Request header for GET', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ ok: true }));
      await api.get('/test');
      const headers = mockFetch.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(headers['X-Festie-Request']).toBeUndefined();
    });
  });

  describe('api.post', () => {
    it('makes a POST request with JSON body', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: { id: '1' }, error: null }));
      await api.post('/festivals', { name: 'New Fest' });
      const callArgs = mockFetch.mock.calls[0]!;
      expect(callArgs[1]!.method).toBe('POST');
      expect(callArgs[1]!.body).toBe(JSON.stringify({ name: 'New Fest' }));
    });

    it('adds Content-Type: application/json for body requests', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: null }));
      await api.post('/test', { x: 1 });
      const headers = mockFetch.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(headers['Content-Type']).toBe('application/json');
    });

    it('adds X-Festie-Request header for mutations', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: null }));
      await api.post('/test', {});
      const headers = mockFetch.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(headers['X-Festie-Request']).toBe('1');
    });
  });

  describe('api.put', () => {
    it('makes a PUT request', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: null }));
      await api.put('/festivals/1', { name: 'Updated' });
      expect(mockFetch.mock.calls[0]![1]!.method).toBe('PUT');
    });
  });

  describe('api.patch', () => {
    it('makes a PATCH request', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: null }));
      await api.patch('/festivals/1', { name: 'Patched' });
      expect(mockFetch.mock.calls[0]![1]!.method).toBe('PATCH');
    });
  });

  describe('api.delete', () => {
    it('makes a DELETE request', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: null }));
      await api.delete('/festivals/1');
      expect(mockFetch.mock.calls[0]![1]!.method).toBe('DELETE');
    });

    it('adds X-Festie-Request header for DELETE', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: null }));
      await api.delete('/festivals/1');
      const headers = mockFetch.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(headers['X-Festie-Request']).toBe('1');
    });
  });

  describe('error handling', () => {
    it('throws ApiClientError on non-OK response', async () => {
      mockFetch.mockResolvedValue(
        jsonResponse({ error: { message: 'Not found', code: 'NOT_FOUND' } }, 404),
      );
      await expect(api.get('/missing')).rejects.toThrow(ApiClientError);
    });

    it('ApiClientError contains status and message', async () => {
      mockFetch.mockResolvedValue(
        jsonResponse({ error: { message: 'Forbidden', code: 'FORBIDDEN' } }, 403),
      );
      try {
        await api.get('/secret');
        expect.fail('should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(ApiClientError);
        const err = e as ApiClientError;
        expect(err.status).toBe(403);
        expect(err.message).toBe('Forbidden');
        expect(err.code).toBe('FORBIDDEN');
      }
    });

    it('includes Retry-After from response headers', async () => {
      mockFetch.mockResolvedValue(
        jsonResponse({ error: { message: 'Too many' } }, 429, { 'Retry-After': '60' }),
      );
      try {
        await api.get('/rate-limited');
        expect.fail('should have thrown');
      } catch (e) {
        const err = e as ApiClientError;
        expect(err.retryAfter).toBe('60');
      }
    });

    it('throws ApiClientError with isNetworkError for fetch failures', async () => {
      mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));
      try {
        await api.get('/offline');
        expect.fail('should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(ApiClientError);
        const err = e as ApiClientError;
        expect(err.status).toBe(0);
        expect(err.isNetworkError).toBe(true);
      }
    });

    it('handles non-JSON error responses gracefully', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => { throw new Error('not json'); },
        headers: { get: () => null },
      });
      await expect(api.get('/crash')).rejects.toThrow('Internal Server Error');
    });
  });

  describe('bearer auth mode', () => {
    it('adds Authorization header when in bearer mode with token', async () => {
      configureApi({ authMode: 'bearer' });
      setAuthToken('my-token');
      mockFetch.mockResolvedValue(jsonResponse({ ok: true }));
      await api.get('/test');
      const headers = mockFetch.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer my-token');
    });

    it('does not add Authorization in cookie mode', async () => {
      configureApi({ authMode: 'cookie' });
      setAuthToken('my-token');
      mockFetch.mockResolvedValue(jsonResponse({ ok: true }));
      await api.get('/test');
      const headers = mockFetch.mock.calls[0]![1]!.headers as Record<string, string>;
      expect(headers['Authorization']).toBeUndefined();
    });

    it('omits credentials in bearer mode', async () => {
      configureApi({ authMode: 'bearer' });
      mockFetch.mockResolvedValue(jsonResponse({ ok: true }));
      await api.get('/test');
      expect(mockFetch.mock.calls[0]![1]!.credentials).toBe('omit');
    });
  });

  describe('401 retry with onUnauthorized', () => {
    it('retries once after successful token refresh', async () => {
      const refreshHandler = vi.fn(async () => true);
      setOnUnauthorized(refreshHandler);

      mockFetch
        .mockResolvedValueOnce(jsonResponse({ error: { message: 'Unauthorized' } }, 401))
        .mockResolvedValueOnce(jsonResponse({ data: { id: '1' }, error: null }));

      const result = await api.get('/protected');
      expect(refreshHandler).toHaveBeenCalledOnce();
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ id: '1' });
    });

    it('does not retry when refresh fails', async () => {
      setOnUnauthorized(async () => false);

      mockFetch.mockResolvedValue(
        jsonResponse({ error: { message: 'Unauthorized' } }, 401),
      );

      await expect(api.get('/protected')).rejects.toThrow('Unauthorized');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['network error', new ApiClientError('offline', 0, undefined, undefined, true), 'hold-network'],
      ['503', new ApiClientError('down', 503), 'hold-edge'],
      ['429', new ApiClientError('slow', 429), 'rate-limited'],
    ])('surfaces a transient refresh failure (%s) so a drain holds the write', async (_label, refreshErr, outcome) => {
      setOnUnauthorized(async () => {
        throw refreshErr;
      });
      mockFetch.mockResolvedValue(jsonResponse({ error: { message: 'Unauthorized' } }, 401));

      const err = await api.post('/protected', {}).catch((e: unknown) => e);
      expect(err).toBe(refreshErr);
      expect(classifyReplayFailure(err, {})).toBe(outcome);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    describe('when the token changed after the request went out', () => {
      const unauthorized = () => jsonResponse({ error: { message: 'Unauthorized' } }, 401);
      const sent = () => mockFetch.mock.calls.map(([url, init]) => [String(url).split('/api/v1').pop(), init!.headers.Authorization]);
      const renew = vi.fn(async () => {
        await api.post('/auth/refresh', {});
        setAuthToken('new');
        return true;
      });
      beforeEach(() => {
        renew.mockClear();
        configureApi({ authMode: 'bearer', onUnauthorized: renew });
      });
      afterEach(() => clearAuthToken());

      it('sends a request that left before the stored token was restored again, without a renewal', async () => {
        mockFetch.mockImplementationOnce(async () => {
          setAuthToken('stored');
          return unauthorized();
        });
        mockFetch.mockResolvedValueOnce(jsonResponse({ data: 'ok', error: null }));
        expect(await api.get('/early')).toBe('ok');
        expect(renew).not.toHaveBeenCalled();
        expect(sent()).toEqual([['/early', undefined], ['/early', 'Bearer stored']]);
      });

      it('keeps the session when a renewal overtakes the session check', async () => {
        setAuthToken('old');
        let answerMe!: (r: unknown) => void;
        let answerRefresh!: (r: unknown) => void;
        mockFetch.mockImplementation((url: string, init: { headers: Record<string, string> }) => {
          if (url.endsWith('/auth/refresh')) return new Promise((r) => (answerRefresh = r));
          if (init.headers.Authorization === 'Bearer new') return Promise.resolve(jsonResponse({ data: 'ok', error: null }));
          if (url.endsWith('/auth/me')) return new Promise((r) => (answerMe = r));
          return Promise.resolve(unauthorized());
        });
        const me = api.get('/auth/me');
        const other = api.get('/other');
        await vi.waitFor(() => expect(answerRefresh).toBeTypeOf('function'));
        // The server has already ended the old session, but its answer to the renewal is still on the way.
        answerMe(unauthorized());
        await Promise.resolve();
        answerRefresh(jsonResponse({ data: { token: 'new' }, error: null }));
        expect(await Promise.all([me, other])).toEqual(['ok', 'ok']);
        expect(renew).toHaveBeenCalledOnce();
      });

      it('does not send it again when the token is the same or the session ended', async () => {
        setAuthToken('old');
        mockFetch.mockResolvedValueOnce(unauthorized());
        await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401 });
        mockFetch.mockImplementationOnce(async () => {
          clearAuthToken();
          setAuthToken('someone-else');
          return unauthorized();
        });
        await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401 });
        expect(mockFetch).toHaveBeenCalledTimes(2);
      });
    });

    it('does not retry on auth routes', async () => {
      setOnUnauthorized(async () => true);

      mockFetch.mockResolvedValue(
        jsonResponse({ error: { message: 'Bad creds' } }, 401),
      );

      await expect(api.post('/auth/login', {})).rejects.toThrow('Bad creds');
      // No retry attempt for auth routes
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('ApiClientError class', () => {
    it('extends Error', () => {
      const err = new ApiClientError('test', 400);
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(ApiClientError);
    });

    it('stores all properties', () => {
      const err = new ApiClientError('msg', 429, 'RATE_LIMIT', '30', false);
      expect(err.message).toBe('msg');
      expect(err.status).toBe(429);
      expect(err.code).toBe('RATE_LIMIT');
      expect(err.retryAfter).toBe('30');
      expect(err.isNetworkError).toBe(false);
    });
  });
  describe('asText', () => {
    it('returns a 200 text body as a string and keeps asText out of fetch', async () => {
      mockFetch.mockResolvedValue({ ...jsonResponse(null), text: async () => '<html>x</html>' });
      const result = await api.get<string>('/export/f/p', { asText: true });
      expect(result).toBe('<html>x</html>');
      expect(mockFetch.mock.calls[0]![1]).not.toHaveProperty('asText');
    });

    it('still throws ApiClientError on a JSON error envelope', async () => {
      mockFetch.mockResolvedValue(jsonResponse({ data: null, error: { message: 'Nope', code: 'NOT_FOUND' } }, 404));
      await expect(api.get('/export/f/p', { asText: true })).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    });
  });
});
