import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom has no layout, so this pins the contract that lets the page area run down to the tab bar: SOS sits in the
// tab row, nothing reserves room for it, and nothing may force #main-content taller than the wrapper leaves it
// (the wrapper clips it, so a taller #main-content hides its own last 60-odd px).
const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
const pages = read('src/styles/pages.css');
const shell = read('src/components/layout/AppShell.tsx');

function rulesFor(selectorPart: string): string[] {
  return [...pages.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.includes(selectorPart)).map((m) => m[2]!);
}

describe('the page area runs down to the tab row', () => {
  it('reserves no strip for SOS on any route', () => {
    for (const body of rulesFor('.main-content')) expect(body).not.toMatch(/margin-bottom/);
    const sources = readdirSync(resolve(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.(tsx?|css)$/.test(file) && !/\.test\.tsx?$/.test(file),
    );
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.filter((file) => /--sos-(band|dock)-/.test(read(`src/${file}`)))).toEqual([]);
  });

  it('gives SOS a slot after the tabs in the bottom bar and at the end of the header, hidden while empty', () => {
    expect(read('src/components/layout/BottomNav.tsx')).toMatch(
      /<\/nav>\s*(\{\/\*.*\*\/\}\s*)?<div id="sos-slot-bar" className="[^"]*\bshrink-0\b[^"]*\bempty:hidden\b[^"]*" \/>\s*<\/div>/,
    );
    expect(read('src/components/layout/Header.tsx')).toMatch(
      /<div id="sos-slot-top" className="[^"]*\bempty:hidden\b[^"]*" \/>\s*<\/div>\s*<\/header>/,
    );
  });

  it('ends the grid scroller below the floating Jump to now and zoom controls on a phone', () => {
    expect(pages).toMatch(/@media \(max-width: 1023px\) \{\s*\.timeline-view \.timeline-scroll \{[^}]*padding-bottom: 3\.25rem;/);
  });

  it('never gives #main-content a min-height above zero, so it shrinks to the wrapper', () => {
    const blocks = rulesFor('#main-content');
    expect(blocks.length).toBeGreaterThan(0);
    for (const body of blocks) {
      for (const m of body.matchAll(/min-height:\s*([^;]+);/g)) expect(m[1]!.trim()).toMatch(/^0(px)?( !important)?$/);
    }
    // The auth branch also has id="main-content" and is allowed min-h-dvh; check the shell one.
    const main = /<main\s+id="main-content"[^>]*?content-area[\s\S]*?>/.exec(shell)![0];
    expect(main).not.toMatch(/min-h-/);
  });
});
