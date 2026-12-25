import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FESTIE_MARK_PATH } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import { describe, expect, it } from 'vitest';

describe('index.html boot shell', () => {
  const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');

  it('paints a static shell inside #root before the bundle loads', () => {
    expect(html).toMatch(/<div id="root">\s*<div class="boot-shell"[\s\S]*Loading Festie…[\s\S]*<\/div>\s*<\/div>/);
  });

  it('adds no inline script or style attribute (CSP)', () => {
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
    expect(html).not.toMatch(/\sstyle="/);
  });

  it('self-hosts Space Grotesk: no Google Fonts host, and the main file is preloaded', () => {
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(html).not.toContain('font-loader.js');
    expect(html).toContain('<link rel="preload" as="font" type="font/woff2" href="/fonts/space-grotesk/space-grotesk-latin.woff2" crossorigin />');
    expect(html.match(/@font-face \{\s*font-family: 'Space Grotesk';/g)).toHaveLength(3);
  });

  it('ships the Space Grotesk files, the licence and inline faces that declare every weight in use', () => {
    const dir = resolve(__dirname, '../public/fonts/space-grotesk');
    // Only the style block: the rest of the page holds absolute share-card URLs.
    const css = /<style>[\s\S]*?<\/style>/.exec(html)![0];
    for (const file of ['space-grotesk-latin.woff2', 'space-grotesk-latin-ext.woff2', 'space-grotesk-vietnamese.woff2']) {
      expect(readFileSync(resolve(dir, file)).subarray(0, 4).toString('latin1')).toBe('wOF2');
      expect(css).toContain(`/fonts/space-grotesk/${file}`);
    }
    expect(readFileSync(resolve(dir, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License');
    expect(css).not.toMatch(/https?:/);
    expect(css.match(/font-weight: 400 700;/g)).toHaveLength(3);
  });

  it('loads the boot guard as an external script before the bundle', () => {
    expect(html).toMatch(/<script src="\/boot-guard\.js"><\/script>\s*<script type="module" src="\/src\/main\.tsx">/);
  });

  it('tells a no-JavaScript visitor to turn it on instead of showing the spinner', () => {
    expect(html).toMatch(/<noscript>[\s\S]*\.boot-shell\s*\{\s*display: none;[\s\S]*needs JavaScript[\s\S]*<\/noscript>/);
  });

  it('hides the boot page for the wait that theme-init.js sets, and shows it at once without one', () => {
    expect(html).toMatch(/\.boot-shell > \* \{\s*animation: boot-in 1ms var\(--boot-wait, -1s\) both;\s*\}/);
    expect(html).toMatch(/@keyframes boot-in \{\s*from \{\s*opacity: 0;\s*\}\s*\}/);
  });

  it('steps through the 34 drawings of boot-guard.js: 10 on translate, then 24 on transform', () => {
    // Both on `transform` would present no frame while script blocks the main thread.
    const share = (drawings: number) => `-${((drawings / 34) * 100).toFixed(4)}%`;
    expect(html).toMatch(
      /\.boot-flag \.waving \{\s*animation:\s*flag-grow 0\.6s steps\(10\) both,\s*flag-wave 1\.43s 0\.6s steps\(24\) infinite;\s*\}/,
    );
    expect(/@keyframes flag-grow \{\s*to \{\s*([^}]*?)\s*\}/.exec(html)?.[1]).toBe(`translate: 0 ${share(10)};`);
    expect(/@keyframes flag-wave \{\s*to \{\s*([^}]*?)\s*\}/.exec(html)?.[1]).toBe(`transform: translateY(${share(24)});`);
  });

  it('gives a failed start a button of 52 and a still flag of 48, and draws that flag without JavaScript too', () => {
    const rule = (selector: string) => new RegExp(`\\n {6}${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(html)![1]!;
    expect(rule('.boot-shell button')).toMatch(/min-height: 52px;[\s\S]*border-radius: 999px;/);
    expect(rule('.boot-flag.still')).toMatch(/width: 48px;\s*height: 48px;/);
    // The mark is drawn once; the no-JavaScript page points to it.
    expect(html.split(FESTIE_MARK_PATH)).toHaveLength(2);
    expect(html).toContain(`<path d="${FESTIE_MARK_PATH}" id="boot-mark" />`);
    expect(html).toMatch(/<noscript>[\s\S]*<div class="boot-flag still" aria-hidden="true">\s*<svg [^>]*><use href="#boot-mark" \/>/);
  });

  it('describes the logo that is in the share picture', () => {
    const alts = [...html.matchAll(/:image:alt"\s+content="([^"]+)"/g)].map((m) => m[1]);
    expect(alts).toHaveLength(2);
    for (const alt of alts) {
      expect(alt).toContain('waving flag');
      expect(alt).not.toContain('crew paths');
    }
  });

  it('keeps the F visible in both schemes: scheme-matched icons and an inline boot flag in each accent', () => {
    expect(html).toContain('href="/favicon.svg" media="(prefers-color-scheme: dark)"');
    expect(html).toContain('href="/favicon-daylight.svg" media="(prefers-color-scheme: light)"');
    expect(/<div class="boot-flag" aria-hidden="true">\s*<svg [^>]*>\s*<path d="([^"]+)"/.exec(html)?.[1]).toBe(FESTIE_MARK_PATH);
    expect(/\n {6}\.boot-flag \{[^}]*fill: (#[0-9a-f]{6});/.exec(html)?.[1]).toBe(colors.accent.aqua.toLowerCase());
    expect(/\[data-theme='daylight'\] \.boot-flag \{[^}]*fill: (#[0-9a-f]{6});/.exec(html)?.[1]).toBe(colorsDaylight.accent.aqua.toLowerCase());
    expect(html).not.toMatch(/<img/);
    for (const name of ['mark.svg', 'mark-daylight.svg']) {
      const master = readFileSync(resolve(__dirname, '../../../docs/brand', name), 'utf8');
      expect(readFileSync(resolve(__dirname, '../public', name), 'utf8')).toBe(master);
    }
  });
});
