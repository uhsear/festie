// The boot overlay must hand off from the native splash without the mark moving, so its
// size and art are pinned to the expo-splash-screen config, and it speaks only real state.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { BOOT_STATUS_DELAY_MS, bootStatusLine } from '../lib/bootStatus';
import { FESTIE_MARK_PATH } from '@festie/shared/brand';
import { colors } from '@festie/shared/tokens';
import { read } from './read-source';

type ViewBox = [x: number, y: number, w: number, h: number];

/** The alpha channel of an 8-bit RGBA PNG. The mobile workspace has no image library. */
function pngAlpha(file: string): { size: number; alpha: (x: number, y: number) => number } {
  const png = readFileSync(join(__dirname, '..', file));
  const size = png.readUInt32BE(16);
  expect([png.readUInt32BE(20), png[24], png[25], png[28]]).toEqual([size, 8, 6, 0]);
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = size * 4 + 1;
  // Each row names the filter its bytes were stored with. The filters never mix channels, so alpha alone is enough.
  for (let row = 0; row < size; row++) {
    const filter = raw[row * stride]!;
    for (let i = row * stride + 4, end = i + size * 4, left = 0, corner = 0; i < end; i += 4) {
      const up = row ? raw[i - stride]! : 0;
      let guess = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : 0;
      if (filter === 4) {
        const toLeft = Math.abs(up - corner);
        const toUp = Math.abs(left - corner);
        const toCorner = Math.abs(left + up - 2 * corner);
        guess = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      }
      corner = up;
      left = (raw[i]! + guess) & 255;
      raw[i] = left;
    }
  }
  return { size, alpha: (x, y) => raw[y * stride + 4 + x * 4]! };
}

const splashIcon = pngAlpha('assets/splash-icon.png');

/** The mark's outline as short straight lines. */
function outline(): [number, number][] {
  const points: [number, number][] = [];
  for (const [, letter, args] of FESTIE_MARK_PATH.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const n = args!.split(' ').map(Number) as [number, number, number, number, number, number];
    if (letter !== 'C') points.push([n[0], n[1]]);
    else {
      const [x, y] = points.at(-1)!;
      for (let i = 1; i <= 16; i++) {
        const [u, v] = [i / 16, 1 - i / 16];
        const at = (p: number, q: number, r: number, s: number) => v * v * v * p + 3 * v * v * u * q + 3 * v * u * u * r + u * u * u * s;
        points.push([at(x, n[0], n[2], n[4]), at(y, n[1], n[3], n[5])]);
      }
    }
  }
  return points;
}

/** The share of splash-icon.png, on every eighth row, that differs from the mark drawn in `viewBox`. */
function shareThatDiffers([x0, y0, w, h]: ViewBox): number {
  const { size, alpha } = splashIcon;
  const line = outline();
  let differs = 0;
  for (let row = 0; row < size; row += 8) {
    const y = y0 + ((row + 0.5) / size) * h;
    const crossings = line.flatMap(([ax, ay], i) => {
      const [bx, by] = line[(i + 1) % line.length]!;
      return ay > y === by > y ? [] : [ax + ((y - ay) / (by - ay)) * (bx - ax)];
    });
    for (let col = 0; col < size; col++) {
      const x = x0 + ((col + 0.5) / size) * w;
      const inside = crossings.filter((cx) => cx > x).length % 2 === 1;
      if (inside !== alpha(col, row) > 127) differs++;
    }
  }
  return differs / ((size * size) / 8);
}

const overlay = read('components/BootOverlay.tsx');
const layout = read('app/_layout.tsx');
const appJson = JSON.parse(read('app.json'));
const splashPlugin = appJson.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];

describe('boot overlay handoff', () => {
  it('draws the mark at the native splash width, from the same art, centred', () => {
    expect(overlay).toContain(`SPLASH_MARK_SIZE = ${splashPlugin.imageWidth}`);
    expect(splashPlugin.resizeMode).toBe('contain');
    expect(splashPlugin.image).toBe('./assets/splash-icon.png');
    expect(overlay).toContain("justifyContent: 'center'");
    const viewBox = /SPLASH_MARK_VIEWBOX = '([^']+)'/.exec(overlay)![1]!.split(' ').map(Number);
    expect(shareThatDiffers(viewBox as ViewBox)).toBeLessThan(0.0002);
    // The check sees a flag that is one drawn pixel off.
    const [x, y, w, h] = viewBox as ViewBox;
    expect(shareThatDiffers([x + w / 200, y, w, h])).toBeGreaterThan(0.001);
  });

  it('starts from the still flag and waves only after it is on screen', () => {
    expect(overlay).toContain("motion={laidOut ? 'breeze' : 'still'}");
    expect(layout).toContain('SplashScreen.setOptions({ duration: duration.fast, fade: true })');
  });

  it('paints the Stage token ground in every theme, not a literal, and fades out', () => {
    expect(overlay).toContain('t.colors.bg.primary');
    expect(overlay).toContain('const t = tokens');
    expect(overlay).not.toContain('MARK_DAYLIGHT');
    expect(overlay).not.toContain('useUIStore');
    expect(colors.bg.primary).toBe(splashPlugin.backgroundColor);
    expect(overlay).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(overlay).toContain('FadeOut');
  });

  it('replaces the spinner in the root layout', () => {
    expect(layout).toContain('<BootOverlay');
    expect(layout).not.toContain('ActivityIndicator');
  });
});

describe('bootStatusLine', () => {
  it('waits 1.5 s before showing a line', () => {
    expect(BOOT_STATUS_DELAY_MS).toBe(1500);
  });
  it('names the saved plan when offline, whatever else is pending', () => {
    expect(bootStatusLine({ offline: true, hydrated: false })).toBe('Opening your saved plan');
    expect(bootStatusLine({ offline: true, hydrated: true })).toBe('Opening your saved plan');
  });
  it('separates the store restore from the generic wait when online', () => {
    expect(bootStatusLine({ offline: false, hydrated: false })).toBe('Restoring your saved data');
    expect(bootStatusLine({ offline: false, hydrated: true })).toBe('Getting Festie ready');
  });
});

describe('splash handoff', () => {
  it('lifts the native splash from the overlay layout', () => {
    expect(overlay).toContain('onLayout={() => setLaidOut(true)}');
    expect(overlay).toContain('if (laidOut) SplashScreen.hideAsync()');
  });
});
