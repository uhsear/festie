import { describe, it, expect, vi } from 'vitest';
import type { StorageAdapter } from '@festie/shared/platform';
import { OFFLINE_QUEUE_KEY, OFFLINE_FAILED_KEY, OFFLINE_QUEUE_CORRUPT_KEY } from '@festie/shared/services/offlineQueueKeys';
import { OFFLINE_QUEUE_KEY as QUEUE_KEY_EXPORTED, OFFLINE_QUEUE_CORRUPT_KEY as CORRUPT_KEY_EXPORTED } from '@festie/shared/services/offlineQueue';
import { createDedupeStorage } from './dedupeStorage';

function fakeBase() {
  const data = new Map<string, string>();
  const base = {
    getItem: vi.fn(async (k: string) => data.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string): Promise<void> => { data.set(k, v); }),
    removeItem: vi.fn(async (k: string): Promise<void> => { data.delete(k); }),
  } satisfies StorageAdapter;
  return { base, data };
}

describe('createDedupeStorage', () => {
  it('skips a write whose value equals the last successful write', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    await s.setItem('festie-crew', 'a');
    await s.setItem('festie-crew', 'a');
    expect(base.setItem).toHaveBeenCalledTimes(1);
  });

  it('issues a changed value, and the next identical value is skipped again', async () => {
    const { base, data } = fakeBase();
    const s = createDedupeStorage(base);
    await s.setItem('k', 'a');
    await s.setItem('k', 'b');
    await s.setItem('k', 'b');
    expect(base.setItem).toHaveBeenCalledTimes(2);
    expect(data.get('k')).toBe('b');
  });

  it('keeps one record per key', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    await s.setItem('k1', 'a');
    await s.setItem('k2', 'a');
    expect(base.setItem).toHaveBeenCalledTimes(2);
  });

  it('re-issues a write after a failed write of the same value', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    await s.setItem('k', 'a');
    base.setItem.mockRejectedValueOnce(new Error('disk full'));
    await expect(s.setItem('k', 'b')).rejects.toThrow('disk full');
    await s.setItem('k', 'b');
    await s.setItem('k', 'a');
    expect(base.setItem.mock.calls.map((c) => c[1])).toEqual(['a', 'b', 'b', 'a']);
  });

  it('does not treat the old value as written while a different write is in flight', async () => {
    const { base, data } = fakeBase();
    const s = createDedupeStorage(base);
    await s.setItem('k', 'a');
    let release!: () => void;
    // Native storage applies writes in call order; only the promise settles late.
    base.setItem.mockImplementationOnce((k, v) => {
      data.set(k, v);
      return new Promise<void>((r) => (release = r));
    });
    const slow = s.setItem('k', 'b');
    await s.setItem('k', 'a');
    release();
    await slow;
    expect(base.setItem.mock.calls.map((c) => c[1])).toEqual(['a', 'b', 'a']);
    expect(data.get('k')).toBe('a');
  });

  it('joins an identical write that is still in flight instead of issuing it again', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    let release!: () => void;
    base.setItem.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const first = s.setItem('k', 'a');
    let joinedDone = false;
    const joined = Promise.resolve(s.setItem('k', 'a')).then(() => (joinedDone = true));
    await Promise.resolve();
    expect(joinedDone).toBe(false);
    release();
    await Promise.all([first, joined]);
    expect(base.setItem).toHaveBeenCalledTimes(1);
  });

  it('rejects a joined caller when the in-flight write fails, then writes again', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    base.setItem.mockRejectedValueOnce(new Error('disk full'));
    const first = s.setItem('k', 'a');
    const joined = s.setItem('k', 'a');
    await expect(first).rejects.toThrow('disk full');
    await expect(joined).rejects.toThrow('disk full');
    await s.setItem('k', 'a');
    expect(base.setItem).toHaveBeenCalledTimes(2);
  });

  it('issues the same value again after removeItem', async () => {
    const { base, data } = fakeBase();
    const s = createDedupeStorage(base);
    await s.setItem('k', 'a');
    await s.removeItem('k');
    await s.setItem('k', 'a');
    expect(base.setItem).toHaveBeenCalledTimes(2);
    expect(data.get('k')).toBe('a');
  });

  it('forgets a write that was in flight when removeItem ran', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    let release!: () => void;
    base.setItem.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const slow = s.setItem('k', 'a');
    await s.removeItem('k');
    release();
    await slow;
    await s.setItem('k', 'a');
    expect(base.setItem).toHaveBeenCalledTimes(2);
  });

  it('always writes the queue, failed and corrupt keys', async () => {
    const { base } = fakeBase();
    const s = createDedupeStorage(base);
    for (const key of [OFFLINE_QUEUE_KEY, OFFLINE_FAILED_KEY, OFFLINE_QUEUE_CORRUPT_KEY]) {
      await s.setItem(key, 'same');
      await s.setItem(key, 'same');
    }
    expect(base.setItem).toHaveBeenCalledTimes(6);
  });

  it('uses the key constants offlineQueue exports', () => {
    expect(QUEUE_KEY_EXPORTED).toBe(OFFLINE_QUEUE_KEY);
    expect(CORRUPT_KEY_EXPORTED).toBe(OFFLINE_QUEUE_CORRUPT_KEY);
  });

  it('passes getItem through', async () => {
    const { base, data } = fakeBase();
    data.set('k', 'v');
    expect(await createDedupeStorage(base).getItem('k')).toBe('v');
  });
});
