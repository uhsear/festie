import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PICTURES, PICTURE_VIEWBOX, pictureAccent, pictureFor, pictureSlot, pictureSlotSmall, type PictureName } from './index';

const NAMES: PictureName[] = ['crew', 'picks', 'map', 'alerts', 'lineup', 'done', 'offline', 'notFound'];
const [, , WIDTH, HEIGHT] = PICTURE_VIEWBOX.split(' ').map(Number) as [number, number, number, number];

describe('pictures', () => {
  it('holds exactly the eight pictures', () => {
    expect(Object.keys(PICTURES).sort()).toEqual([...NAMES].sort());
  });

  describe.each(NAMES)('%s', (name) => {
    const { quiet, ink, flag } = PICTURES[name];
    const paths = [quiet, ink, flag].filter((d) => d !== undefined);

    it('has a flag', () => {
      expect(flag).toMatch(/^M/);
    });

    it('is absolute move, line, curve and close commands only, so web and phone draw it alike', () => {
      for (const d of paths) expect(d).toMatch(/^M[\d\s.MLCZ]+Z$/);
    });

    it('keeps every point inside the viewBox', () => {
      for (const d of paths) {
        const n = (d.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
        expect(n.length % 2).toBe(0);
        n.forEach((v, i) => expect(v).toBeLessThanOrEqual(i % 2 ? HEIGHT : WIDTH));
      }
    });

    it('stays under 2 KB', () => {
      expect(paths.join('').length).toBeLessThan(2048);
    });
  });

  it('draws the picks picture as three pick signs, with no quiet bar beside them that looks like content that has not loaded', () => {
    expect(Object.keys(PICTURES.picks)).toEqual(['ink', 'flag']);
  });

  it('has no picture for a failed load, and is amber for the offline picture only', () => {
    expect(pictureFor('loadError')).toBeNull();
    for (const name of NAMES) {
      expect(pictureFor(name)).toBe(name);
      expect(pictureAccent(name)).toBe(name === 'offline' ? 'amber' : 'aqua');
    }
  });

  it('has a 160 by 112 slot and a 96 by 67 one', () => {
    expect([WIDTH, HEIGHT]).toEqual([160, 112]);
    expect(pictureSlot).toEqual({ width: 160, height: 112 });
    expect(pictureSlotSmall).toEqual({ width: 96, height: 67 });
  });

  it('keeps the metadata module free of the art so web can load it on first paint', () => {
    const meta = readFileSync(join(__dirname, 'meta.ts'), 'utf8');
    expect(meta).not.toMatch(/from\s+['"]\.\/pictures['"]/);
    expect(meta).not.toMatch(/M\d[\d.]* \d/);
  });
});
