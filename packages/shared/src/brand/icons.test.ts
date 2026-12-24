import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_SECTIONS } from '../utils/navigation';
import { APP_SECTION_ICON, FESTIE_ICONS, FESTIE_ICON_TAB_STROKE, festieIconParts, type FestieIconName } from './icons';

const names = Object.keys(FESTIE_ICONS) as FestieIconName[];
const tabs = resolve(dirname(fileURLToPath(import.meta.url)), '../../../mobile/assets/tabs');

describe('festie icon path data', () => {
  it.each(names)('%s is absolute move, line, curve and close commands inside the 24 grid', (name) => {
    for (const { d } of [...festieIconParts(name), ...festieIconParts(name, true)]) {
      expect(d).toMatch(/^M[\d. MLCZ]+$/);
      for (const v of d.match(/[\d.]+/g)!) expect(Number(v)).toBeLessThanOrEqual(24);
    }
  });

  it('gives every tab its own icon', () => {
    expect(APP_SECTIONS.map(({ key }) => APP_SECTION_ICON[key])).toEqual(['lineup', 'picks', 'crew', 'map', 'more']);
  });

  it('never fills a part that has its own stroke width', () => {
    for (const part of festieIconParts('picks', true)) expect(part).toMatchObject({ fill: 'none', strokeWidth: 3 });
  });

  it('uses the line cut, filled, where an icon has no solid cut of its own', () => {
    expect(festieIconParts('must', true)).toEqual(festieIconParts('must'));
    expect(festieIconParts('map', true)).not.toEqual(festieIconParts('map'));
  });
});

describe('phone tab icons', () => {
  const cuts = Object.values(APP_SECTION_ICON).flatMap((name) =>
    [false, true].map((solid) => [`${name}-${solid ? 'solid' : 'line'}`, festieIconParts(name, solid)] as const),
  );

  it('are drawn from the current paths (run `npm run build:brand` after a change)', () => {
    const drawn = createHash('sha256').update(JSON.stringify([FESTIE_ICON_TAB_STROKE, cuts])).digest('hex');
    expect(readFileSync(resolve(tabs, 'paths.sha256'), 'utf8').trim()).toBe(drawn);
  });

  it.each(cuts.map(([file]) => file))('%s is 24 pt at 1x to 4x', (file) => {
    for (const scale of [1, 2, 3, 4]) {
      const header = readFileSync(resolve(tabs, `${file}${scale > 1 ? `@${scale}x` : ''}.png`));
      expect([header.readUInt32BE(16), header.readUInt32BE(20)]).toEqual([24 * scale, 24 * scale]);
    }
  });
});
