import { describe, it, expect } from 'vitest';
import { classifySetLinkError } from './setLinkError';

describe('classifySetLinkError', () => {
  it('treats a network error as offline', () => {
    expect(classifySetLinkError({ isNetworkError: true })).toBe('offline');
  });
  it('treats a 404 as gone', () => {
    expect(classifySetLinkError({ status: 404 })).toBe('gone');
  });
  it('treats a 5xx, timeout or unknown error as a retryable error', () => {
    expect(classifySetLinkError({ status: 503 })).toBe('error');
    expect(classifySetLinkError(new Error('boom'))).toBe('error');
    expect(classifySetLinkError(null)).toBe('error');
  });
});
