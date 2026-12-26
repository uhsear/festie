import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const toBlob = vi.fn();
const getFontEmbedCSS = vi.fn();
vi.mock('html-to-image', () => ({
  toBlob: (...a: unknown[]) => toBlob(...a),
  getFontEmbedCSS: (...a: unknown[]) => getFontEmbedCSS(...a),
}));

import { mapErrorToUserMessage } from '@festie/shared/services/errors';
import { captureAndShareImage, captureAndShareImages } from './shareImage';

const OPTS = { width: 10, height: 20, filename: 'x.png', title: 'X' };

/** A browser that no longer accepts the tap, because the images took too long. Returns the spy on download clicks. */
const refuseShare = () => {
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  Object.defineProperty(navigator, 'share', {
    value: () => Promise.reject(new DOMException('Must be handling a user gesture', 'NotAllowedError')),
    configurable: true,
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
};

describe('captureAndShareImage', () => {
  beforeEach(() => {
    toBlob.mockReset();
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });

  it('throws Capture failed on a null blob', async () => {
    toBlob.mockResolvedValue(null);
    await expect(captureAndShareImage(document.createElement('div'), OPTS)).rejects.toThrow('Capture failed');
  });

  it("a failed capture shows the caller's own sentence, whatever the browser says", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sentence = "Couldn't make the image. Try again.";
    const said = (run: Promise<unknown>) => run.then(() => 'no error', (e: unknown) => mapErrorToUserMessage(e, sentence));
    const failures = [() => Promise.resolve(null), () => Promise.reject(new Error("Failed to execute 'toBlob'"))];
    for (const failure of failures) {
      toBlob.mockImplementation(failure);
      getFontEmbedCSS.mockResolvedValue('');
      expect(await said(captureAndShareImage(document.createElement('div'), OPTS))).toBe(sentence);
      expect(await said(captureAndShareImages([document.createElement('div')], { ...OPTS, filenames: [] }))).toBe(sentence);
    }
  });

  it('asks for the fonts under their own address, so the copy stored for offline use is found', async () => {
    toBlob.mockResolvedValue(new Blob(['a']));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await captureAndShareImage(document.createElement('div'), OPTS);
    await captureAndShareImages([document.createElement('div')], { ...OPTS, filenames: ['x.png'] });
    expect(toBlob).toHaveBeenCalledTimes(2);
    for (const [, options] of toBlob.mock.calls) expect(options).not.toHaveProperty('cacheBust');
  });

  it('downloads when files cannot be shared', async () => {
    toBlob.mockResolvedValue(new Blob(['a']));
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await expect(captureAndShareImage(document.createElement('div'), OPTS)).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('returns cancelled on AbortError from share', async () => {
    toBlob.mockResolvedValue(new Blob(['a']));
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      value: () => Promise.reject(new DOMException('x', 'AbortError')),
      configurable: true,
    });
    await expect(captureAndShareImage(document.createElement('div'), OPTS)).resolves.toBe('cancelled');
  });

  it('downloads the finished image when the browser refuses the share', async () => {
    toBlob.mockResolvedValue(new Blob(['a']));
    const click = refuseShare();
    await expect(captureAndShareImage(document.createElement('div'), OPTS)).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(1);
  });

  describe('the link', () => {
    const shareWith = async (opts: Parameters<typeof captureAndShareImage>[1]) => {
      const share = vi.fn(async (_data: ShareData) => undefined);
      toBlob.mockResolvedValue(new Blob(['a']));
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      await expect(captureAndShareImage(document.createElement('div'), opts)).resolves.toBe('shared');
      return share.mock.calls[0]![0];
    };

    it('passes text and url to the share sheet with the image', async () => {
      const link = { text: 'EDC on Festie', url: 'https://festie.us/f/edc?ref=share-wrap' };
      const arg = await shareWith({ ...OPTS, link });
      expect(arg.title).toBe('X');
      expect(arg.text).toBe(link.text);
      expect(arg.url).toBe(link.url);
      expect(arg.files).toHaveLength(1);
    });

    it('shares the image alone when no link is given', async () => {
      const arg = await shareWith(OPTS);
      expect(arg.url).toBeUndefined();
      expect(arg.text).toBeUndefined();
    });
  });
});

describe('captureAndShareImages', () => {
  const nodes = () => [document.createElement('div'), document.createElement('div'), document.createElement('div')];
  const opts = { width: 10, height: 20, filenames: ['a.png', 'b.png', 'c.png'], title: 'X' };
  beforeEach(() => {
    toBlob.mockReset().mockResolvedValue(new Blob(['a']));
    getFontEmbedCSS.mockReset().mockResolvedValue('@font-face{}');
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });

  it('embeds fonts once and shares all files in one call', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    await expect(captureAndShareImages(nodes(), opts)).resolves.toBe('shared');
    expect(getFontEmbedCSS).toHaveBeenCalledTimes(1);
    expect(toBlob).toHaveBeenCalledTimes(3);
    expect(toBlob.mock.calls.every((c) => (c[1] as { fontEmbedCSS: string }).fontEmbedCSS === '@font-face{}')).toBe(true);
    expect(share).toHaveBeenCalledTimes(1);
    expect((share.mock.calls[0]![0] as { files: File[] }).files.map((f) => f.name)).toEqual(['a.png', 'b.png', 'c.png']);
  });

  it('downloads each file when files cannot be shared', async () => {
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await expect(captureAndShareImages(nodes(), opts)).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(3);
  });

  it('downloads every finished image when the browser refuses the share', async () => {
    const click = refuseShare();
    await expect(captureAndShareImages(nodes(), opts)).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(3);
  });
});
