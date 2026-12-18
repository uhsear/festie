import { describe, it, expect, vi, afterEach } from 'vitest';
import { spotifySmallImage, prefetchSmallImage } from './spotifyImage';

const HASH = '0123456789abcdef0123456789abcdef01234567';
const BIG = `https://i.scdn.co/image/ab6761610000e5eb${HASH}`;
const SMALL = `https://i.scdn.co/image/ab6761610000f178${HASH}`;

describe('spotifySmallImage', () => {
  it('rewrites a 640 px artist photo to the 160 px variant', () => {
    expect(spotifySmallImage(BIG)).toBe(SMALL);
  });

  it.each([
    ['album art', `https://i.scdn.co/image/ab67616d0000b273${HASH}`],
    ['the 160 px artist variant', SMALL],
    ['the 320 px artist variant', `https://i.scdn.co/image/ab67616100005174${HASH}`],
    ['another host', `https://example.com/image/ab6761610000e5eb${HASH}`],
    ['plain http', `http://i.scdn.co/image/ab6761610000e5eb${HASH}`],
    ['a user avatar', '/api/avatars/u1.png'],
    ['a query-string lookalike', `https://evil.test/?u=${BIG}`],
  ])('leaves %s unchanged', (_label, url) => {
    expect(spotifySmallImage(url)).toBe(url);
  });

  it('passes null and undefined through as undefined', () => {
    expect(spotifySmallImage(undefined)).toBeUndefined();
    expect(spotifySmallImage(null)).toBeUndefined();
    expect(spotifySmallImage('')).toBe('');
  });
});

describe('prefetchSmallImage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('warms the same small URL the render sites request, so prefetch and render share a cache key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', fetchMock);
    await prefetchSmallImage(BIG);
    expect(fetchMock).toHaveBeenCalledWith(spotifySmallImage(BIG), { mode: 'no-cors' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(SMALL);
  });
});
