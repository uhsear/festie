import { describe, it, expect } from 'vitest';

// offlineQueue first: on Expo web it loaded ahead of api.ts and read ApiClientError
// through the api <-> offlineQueue cycle before the class existed.
import * as offlineQueue from '../offlineQueue';
import * as api from '../api';
import * as services from '../index';
import { ApiClientError } from '../apiError';

describe('ApiClientError', () => {
  it('is one class on every import path', () => {
    expect(offlineQueue.ApiClientError).toBe(ApiClientError);
    expect(api.ApiClientError).toBe(ApiClientError);
    expect(services.ApiClientError).toBe(ApiClientError);
  });

  it('keeps its fields and instanceof', () => {
    const err = new offlineQueue.ApiClientError('Slow down', 429, 'RATE_LIMITED', '60', false, { a: 1 });
    expect(err).toBeInstanceOf(api.ApiClientError);
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({ message: 'Slow down', status: 429, code: 'RATE_LIMITED', retryAfter: '60', isNetworkError: false, details: { a: 1 } });
  });
});
