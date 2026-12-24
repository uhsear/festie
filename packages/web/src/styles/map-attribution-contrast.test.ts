import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/theme.generated.css'), 'utf8');
const components = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
const pages = readFileSync(resolve(process.cwd(), 'src/styles/pages.css'), 'utf8');
const crewMap = readFileSync(resolve(process.cwd(), 'src/components/crew/CrewMap.tsx'), 'utf8');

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

describe('map attribution contrast', () => {
  const daylightStart = css.indexOf(":root[data-theme='daylight']");
  const themes = { stage: css.slice(0, daylightStart), daylight: css.slice(daylightStart) };

  it('paints an opaque background, so the map cannot lower the contrast', () => {
    expect(components).toMatch(/\.maplibregl-ctrl-attrib \{\s*background: var\(--color-bg-primary\);/);
  });

  it('starts the credit collapsed behind the (i) button', () => {
    expect(crewMap).toContain("attributionControl: { compact: true }");
    expect(crewMap).toContain("classList.remove('maplibregl-compact-show')");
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

    it('keeps the credit box the size of its (i) button open and collapsed, so the collapse moves nothing', () => {
      expect(components).toMatch(
        /\.maplibregl-ctrl-attrib\.maplibregl-compact-show \{\s*padding: 2px 24px 2px 0;/,
      );
      expect(components).toMatch(
        /\.maplibregl-compact-show \.maplibregl-ctrl-attrib-inner \{\s*position: absolute;\s*right: 100%;/,
      );
    });

    it('cancels the page padding and the frame on the map box, and restores them from sm up', () => {
      expect(crewMap).toContain('-mx-4 border-y border-border sm:mx-0 sm:rounded-xl sm:border');
    });
  });

  it('gives every marker kind, peers and SOS included, a 44px tap target', () => {
    const rule = /([^{}]*)::after \{\s*content: '';[^}]*inline-size: 44px;\s*block-size: 44px;/.exec(components)![0];
    for (const cls of ['map', 'stage', 'amenity', 'peer', 'sos']) expect(rule).toContain(`.festie-${cls}-marker::after`);
  });

  it('clears the focus ring a tap leaves on the credit button, and keeps it for the keyboard', () => {
    expect(components).toMatch(/\.maplibregl-ctrl-attrib-button:focus:not\(:focus-visible\) \{\s*box-shadow: none;/);
  });

  it('draws amenities over stage names on the crew map, and under them in the editor, which draws every pin', () => {
    const rank = (selector: string) =>
      Number(new RegExp(`(?:^|\\n)${selector} \\{[^}]*z-index: (\\d+);`).exec(components)![1]);
    const [amenity, meetingPoint] = [rank('\\.festie-amenity-marker'), rank('\\.festie-map-marker')];
    expect(amenity).toBeGreaterThan(rank('\\.festie-stage-marker'));
    expect(amenity).toBeLessThan(meetingPoint);
    expect(rank('\\.festie-map-editor \\.festie-stage-marker')).toBeGreaterThan(amenity);
    expect(crewMap).toMatch(/festie-map-canvas \$\{authoring \? 'festie-map-editor ' : ''\}/);
  });

  it('sets no raw 10px font size on the map chips and tags', () => {
    expect(components).not.toMatch(/\.festie-(peer-chip|stage-tag|zone-label) \{[^}]*font-size: 10px/);
  });

  for (const [name, block] of Object.entries(themes)) {
    it(`${name}: muted text and primary links reach 4.5:1`, () => {
      const bg = token(block, '--color-bg-primary');
      expect(ratio(token(block, '--color-text-muted'), bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(block, '--color-text-primary'), bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
