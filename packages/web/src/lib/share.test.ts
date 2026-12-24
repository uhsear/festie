import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareOrCopy } from './share';

const DATA = { title: 'HAYLA', url: 'https://festie.us/set/s1' };

describe('shareOrCopy', () => {
  const writeText = vi.fn();
  const setShare = (value: unknown) => Object.defineProperty(navigator, 'share', { value, configurable: true });

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setShare(undefined);
  });

  it('shares through the native sheet and copies nothing', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    await expect(shareOrCopy(DATA, DATA.url)).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith(DATA);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies nothing when the user dismisses the sheet', async () => {
    setShare(vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')));
    await expect(shareOrCopy(DATA, DATA.url)).resolves.toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies when there is no share sheet, or it fails to open', async () => {
    await expect(shareOrCopy(DATA, 'text to copy')).resolves.toBe('copied');
    setShare(vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError')));
    await expect(shareOrCopy(DATA, 'text to copy')).resolves.toBe('copied');
    expect(writeText.mock.calls).toEqual([['text to copy'], ['text to copy']]);
  });

  it('reports a copy the browser refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    await expect(shareOrCopy(DATA, DATA.url)).resolves.toBe('failed');
  });
});
