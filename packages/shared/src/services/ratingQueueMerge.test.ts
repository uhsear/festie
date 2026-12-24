import { afterEach, describe, it, expect } from 'vitest';
import { useUIStore } from '../stores/uiStore';
import { forgetReplacedFailure, leftAfterSent, leftToQueue } from './offlineQueue';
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

  it('clears the stored note when a new rating replaces a queued DELETE, and keeps it cleared after more stars', () => {
    const next = { method: 'POST', url: '/ratings/s1', body: { rating: 5 }, idempotencyKey: 'key-5' };
    const merged = keepQueuedNote(next, { method: 'DELETE', url: '/ratings/s1' });
    expect(merged).toEqual({ ...next, body: { rating: 5, note: '' }, idempotencyKey: 'key-5:note' });
    expect(keepQueuedNote({ ...next, body: { rating: 3 } }, merged).body).toEqual({ rating: 3, note: '' });
  });

  it.each([
    ['nothing is queued', { method: 'POST', url: '/ratings/s1', body: { rating: 5 } }, undefined],
    ['the queued rating has no note', { method: 'POST', url: '/ratings/s1', body: { rating: 5 } }, { ...queued, body: { rating: 4 } }],
    ['the new write is a DELETE', { method: 'DELETE', url: '/ratings/s1' }, queued],
    ['the new write has its own note and the queued one is a DELETE', { method: 'POST', url: '/ratings/s1', body: { rating: 5, note: 'new' } }, { method: 'DELETE', url: '/ratings/s1' }],
    ['a DELETE for another set is queued', { method: 'POST', url: '/ratings/s2', body: { rating: 5 } }, { method: 'DELETE', url: '/ratings/s1' }],
    ["the new note is ''", { method: 'POST', url: '/ratings/s1', body: { rating: 5, note: '' } }, queued],
    ['the new write has its own note', { method: 'POST', url: '/ratings/s1', body: { rating: 5, note: 'new' } }, queued],
    ['the ratings are for different sets', { method: 'POST', url: '/ratings/s2', body: { rating: 5 } }, queued],
    ['the URL is not a rating', { method: 'POST', url: '/crews/c1/expenses', body: { amount: 5 } }, { ...queued, url: '/crews/c1/expenses' }],
  ])('returns the new write unchanged when %s', (_n, next, old) => {
    expect(keepQueuedNote(next, old)).toBe(next);
  });
});

describe('new stars after a cleared rating that never reached the server', () => {
  const rate = { clientId: 'rate-s1', url: '/ratings/s1' };
  const cleared = { ...rate, method: 'DELETE', label: 'Remove rating', idempotencyKey: 'key-clear', maybeSent: true, createdAt: 1 };
  const stars = { ...rate, method: 'POST', body: { rating: 5 }, createdAt: 2 };
  // A DELETE left here would remove the new rating.
  const rated = { method: 'POST', body: { rating: 5, note: '' }, label: 'Add rating', maybeSent: false };

  afterEach(() => useUIStore.setState({ failedSync: [] }));

  it('turn the held DELETE into the new rating once they are sent', () => {
    const left = leftAfterSent(stars, cleared);
    expect(left).toMatchObject(rated);
    expect(left!.idempotencyKey).not.toBe('key-clear');
  });

  it('stay queued when the older DELETE times out', () => {
    expect(leftToQueue([stars], cleared, 1)).toMatchObject({ ...rated, madeAt: 2 });
  });

  it('turn the failed DELETE into the new rating', async () => {
    useUIStore.setState({ failedSync: [{ ...cleared, error: 'x', at: 1 }] });
    await forgetReplacedFailure({ ...stars, wholeValue: true });
    expect(useUIStore.getState().failedSync).toEqual([expect.objectContaining(rated)]);
  });

  it('do not replace a DELETE that is newer than they are', () => {
    const newer = { ...cleared, createdAt: 3 };
    expect(leftAfterSent(stars, newer)).toBe(newer);
    expect(leftToQueue([newer], stars, 2)).toBeNull();
  });
});
