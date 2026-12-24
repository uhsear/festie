import { describe, expect, it, vi } from 'vitest';
import { qrQuietZone } from '../components/manage/FestivalLinkPoster';

const encoded = vi.hoisted(() => [] as string[]);

vi.mock('react-native', () => ({ StyleSheet: { create: (s: object) => s }, Text: () => null, View: () => null }));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null }));
vi.mock('react-native-qrcode-svg', () => ({ default: () => null }));
vi.mock('../hooks/useTokens', () => ({ posterFont: () => ({}) }));
vi.mock('../components/wrap/PosterLockup', () => ({ default: () => null }));
// A 29 module code, and a record of each time one is built.
vi.mock('react-native-qrcode-svg/src/genMatrix', () => ({
  default: (value: string) => {
    encoded.push(value);
    return Array.from({ length: 29 }, () => []);
  },
}));

describe('qrQuietZone', () => {
  it('gives a 4 module edge in the units of the bare code', () => {
    const size = 290;
    expect(qrQuietZone('https://festie.us/f/a', size) / (size / 29)).toBe(4);
  });

  it('encodes a link once, however often the screen renders', () => {
    encoded.length = 0;
    qrQuietZone('https://festie.us/f/b', 290);
    qrQuietZone('https://festie.us/f/b', 290);
    qrQuietZone('https://festie.us/f/b', 200);
    expect(encoded).toEqual(['https://festie.us/f/b']);
  });
});
