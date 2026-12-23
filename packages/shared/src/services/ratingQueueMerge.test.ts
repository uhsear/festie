import { describe, it, expect } from 'vitest';
import { keepQueuedNote } from './ratingQueueMerge';

const queued = { method: 'POST', url: '/ratings/s1', body: { rating: 4, note: 'best drop' } };

describe('keepQueuedNote', () => {
  it('carries the queued note into a new rating without one, and leaves both inputs alone', () => {
    const next = { clientId: 'rate-s1', method: 'POST', url: '/ratings/s1', body: { rating: 5 } };
    expect(keepQueuedNote(next, queued)).toEqual({ ...next, body: { rating: 5, note: 'best drop' } });
    expect(next.body).toEqual({ rating: 5 });
    expect(queued.body).toEqual({ rating: 4, note: 'best drop' });
  });

  it('gives the merged write its own key, because the server may have cached a response under the old one', () => {
    const next = { method: 'POST', url: '/ratings/s1', body: { rating: 5 }, idempotencyKey: 'key-5' };
    expect(keepQueuedNote(next, queued).idempotencyKey).toBe('key-5:note');
    expect(keepQueuedNote(next, undefined).idempotencyKey).toBe('key-5');
  });

  it("carries a queued '' too, so a cleared note stays cleared", () => {
    const next = { method: 'POST', url: '/ratings/s1', body: { rating: 5 } };
    expect(keepQueuedNote(next, { ...queued, body: { rating: 4, note: '' } }).body).toEqual({ rating: 5, note: '' });
  });

  it.each([
    ['nothing is queued', { method: 'POST', url: '/ratings/s1', body: { rating: 5 } }, undefined],
    ['the queued rating has no note', { method: 'POST', url: '/ratings/s1', body: { rating: 5 } }, { ...queued, body: { rating: 4 } }],
    ['the new write is a DELETE', { method: 'DELETE', url: '/ratings/s1' }, queued],
    ['the queued write is a DELETE', { method: 'POST', url: '/ratings/s1', body: { rating: 5 } }, { method: 'DELETE', url: '/ratings/s1' }],
    ["the new note is ''", { method: 'POST', url: '/ratings/s1', body: { rating: 5, note: '' } }, queued],
    ['the new write has its own note', { method: 'POST', url: '/ratings/s1', body: { rating: 5, note: 'new' } }, queued],
    ['the ratings are for different sets', { method: 'POST', url: '/ratings/s2', body: { rating: 5 } }, queued],
    ['the URL is not a rating', { method: 'POST', url: '/crews/c1/expenses', body: { amount: 5 } }, { ...queued, url: '/crews/c1/expenses' }],
  ])('returns the new write unchanged when %s', (_n, next, old) => {
    expect(keepQueuedNote(next, old)).toBe(next);
  });
});
