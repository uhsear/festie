import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARK_INK, MARKS_CSS } from '@festie/shared/map/marksCss';

const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.generated.css'), 'utf8');
const components = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
const pages = readFileSync(resolve(process.cwd(), 'src/styles/pages.css'), 'utf8');

function token(block: string, name: string): string {
  return new RegExp(`${name}: *(#[0-9a-f]{6})`, 'i').exec(block)![1]!;
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// That the credit starts folded, and what a tap near a mark opens, is tested in shared: mapPage.test.ts, mapLayout.test.ts.
describe('map attribution contrast', () => {
  const daylightStart = css.indexOf(":root[data-theme='daylight']");
  const themes = { stage: css.slice(0, daylightStart), daylight: css.slice(daylightStart) };

  it('paints an opaque background, so the map cannot lower the contrast', () => {
    expect(MARKS_CSS).toMatch(/\.maplibregl-ctrl-attrib\{[^}]*background:var\(--g\)!important;color:var\(--t\)/);
    expect(MARKS_CSS).toMatch(/\.maplibregl-ctrl-attrib a\{color:var\(--t\)/);
    for (const { ground, text } of Object.values(MARK_INK)) {
      expect(ground).toMatch(/^#[0-9a-f]{6}$/);
      expect(ratio(text, ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  // 390 by 844 is measured in tests/e2e/responsive-design.spec.ts; jsdom has no layout.
  describe('full-bleed layout below 640px', () => {
    it('drops the shell padding for the map page', () => {
      expect(pages).toMatch(
        /@media \(max-width: 639px\) \{\s*#main-content:has\(\.map-page\) \{\s*padding-inline: 0;/,
      );
    });

    it('drops the shell padding from the first paint, keyed on the current Map tab, so the page does not jump when its chunk mounts', () => {
      expect(components).toMatch(
        /@media \(max-width: 639px\) \{\s*body:has\(nav\[aria-label='Primary'\] a\[href='\/map'\]\[aria-current='page'\]\) #main-content \{\s*padding-inline: 0;/,
      );
    });
  });

  it('clears the focus ring a tap leaves on the credit button, and keeps it for the keyboard', () => {
    expect(MARKS_CSS).toMatch(/\.maplibregl-ctrl-attrib-button:focus:not\(:focus-visible\)\{box-shadow:none\}/);
  });

  it('sets no font size under 11px on the marks', () => {
    const sizes = [...MARKS_CSS.matchAll(/font(?:-size)?:[^;}]*?([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(8);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
  });

  for (const [name, block] of Object.entries(themes)) {
    it(`${name}: muted text and primary links reach 4.5:1`, () => {
      const bg = token(block, '--color-bg-primary');
      expect(ratio(token(block, '--color-text-muted'), bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(block, '--color-text-primary'), bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
