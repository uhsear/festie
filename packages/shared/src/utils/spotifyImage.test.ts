import { describe, it, expect } from 'vitest';
import { spotifySmallImage } from './spotifyImage';

const HASH = '0123456789abcdef0123456789abcdef01234567';

describe('spotifySmallImage', () => {
  it('rewrites an artist photo to the 160 px variant', () => {
    expect(spotifySmallImage(`https://i.scdn.co/image/ab6761610000e5eb${HASH}`)).toBe(
      `https://i.scdn.co/image/ab6761610000f178${HASH}`,
    );
  });

  it.each([
    ['album art', `https://i.scdn.co/image/ab67616d0000b273${HASH}`],
    ['the 64 px artist variant', `https://i.scdn.co/image/ab6761610000f178${HASH}`],
    ['the 640 px artist variant', `https://i.scdn.co/image/ab6761610000${'5174'}${HASH}`],
    ['another host', `https://example.com/image/ab6761610000e5eb${HASH}`],
    ['plain http', `http://i.scdn.co/image/ab6761610000e5eb${HASH}`],
    ['a user avatar', '/api/avatars/u1.png'],
    ['a query-string lookalike', `https://evil.test/?u=https://i.scdn.co/image/ab6761610000e5eb${HASH}`],
  ])('leaves %s unchanged', (_label, url) => {
    expect(spotifySmallImage(url)).toBe(url);
  });

  it('passes null and undefined through as undefined', () => {
    expect(spotifySmallImage(undefined)).toBeUndefined();
    expect(spotifySmallImage(null)).toBeUndefined();
    expect(spotifySmallImage('')).toBe('');
  });
});
