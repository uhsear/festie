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

describe('a queued status position', () => {
  const url = '/crews/c1/status';
  const lostAt = '2026-12-05T20:00:00.000Z';
  const pin = { lat: 1, lng: 2 };
  const lost = { clientId: 'status-me', method: 'PUT', url, label: 'Lost', idempotencyKey: 'key-lost', maybeSent: true, createdAt: 1, body: { status: 'lost', note: null, position: pin, capturedAt: lostAt } };
  const atStage = { clientId: 'status-me', method: 'PUT', url, idempotencyKey: 'key-stage', createdAt: 2, body: { status: 'at-stage', note: 'Main', capturedAt: '2026-12-05T21:00:00.000Z' } };
  // The time of the fix, not of the new status: an old position must not look fresh.
  const merged = { ...atStage.body, position: { ...pin, capturedAt: lostAt } };

  afterEach(() => useUIStore.setState({ failedSync: [] }));

  it('goes into a newer status without one, with the time it was captured and a new key', () => {
    expect(keepQueuedNote(atStage, lost)).toEqual({ ...atStage, body: merged, idempotencyKey: 'key-stage:position' });
    expect(atStage.body).not.toHaveProperty('position');
  });

  it('keeps its first time through a third status', () => {
    const third = { ...atStage, body: { status: 'break', position: null, capturedAt: '2026-12-05T22:00:00.000Z' } };
    expect(keepQueuedNote(third, keepQueuedNote(atStage, lost)).body).toEqual({ ...third.body, position: { ...pin, capturedAt: lostAt } });
  });

  it('stays with a queued Clear, which still clears the status, ETA, note and target', () => {
    const clear = { status: null, targetMeetingPointId: null, etaMinutes: null, note: null, capturedAt: '2026-12-05T21:00:00.000Z' };
    expect(keepQueuedNote({ ...atStage, body: clear }, lost).body).toEqual({ ...clear, position: merged.position });
  });

  it.each([
    ['nothing is queued', atStage, undefined],
    ['the new status has its own position', { ...atStage, body: { ...atStage.body, position: { lat: 3, lng: 4 } } }, lost],
    ['the queued status has no position', atStage, { ...lost, body: { status: 'lost', capturedAt: lostAt } }],
    ['the time of the queued position is unknown', atStage, { ...lost, body: { status: 'lost', position: pin } }],
    ['the statuses are for different crews', { ...atStage, url: '/crews/c2/status' }, lost],
    ['the URL is not a crew status', { ...atStage, url: '/crews/c1/days' }, { ...lost, url: '/crews/c1/days' }],
  ])('leaves the new write unchanged when %s', (_n, next, old) => {
    expect(keepQueuedNote(next, old)).toBe(next);
  });

  const resent = { body: merged, maybeSent: false };

  it('is still sent after a newer status went out, with the newer status', () => {
    const left = leftAfterSent(atStage, lost);
    expect(left).toMatchObject(resent);
    expect(left!.idempotencyKey).not.toBe('key-lost');
    expect(leftAfterSent({ ...atStage, body: { ...atStage.body, position: { lat: 3, lng: 4 } } }, lost)).toBeNull();
  });

  it('joins the newer queued status when its own request times out', () => {
    expect(leftToQueue([atStage], lost, 1)).toMatchObject({ ...resent, madeAt: 2 });
  });

  it('stays in the failed list with the newer status', async () => {
    useUIStore.setState({ failedSync: [{ ...lost, error: 'x', at: 1 }] });
    await forgetReplacedFailure({ ...atStage, wholeValue: true });
    expect(useUIStore.getState().failedSync).toEqual([expect.objectContaining(resent)]);
  });
});
