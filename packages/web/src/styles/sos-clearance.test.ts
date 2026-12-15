import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom has no layout, so this pins the contract that decides whether the last row of a page can scroll above the
// SOS dock: the shell wrapper keeps the dock's band as margin, and nothing may force #main-content taller than the
// wrapper leaves it (the wrapper clips it, so a taller #main-content hides its own last 60-odd px).
const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
const pages = read('src/styles/pages.css');
const router = read('src/router.tsx');
const shell = read('src/components/layout/AppShell.tsx');

const routePaths = [...router.matchAll(/^\s*path: '([^']+)',/gm)].map((m) => m[1]!);

// Routes that scroll somewhere other than #main-content, each with the rule that keeps their last row clear.
const OVERLAY_ROUTES = ['/map'];
const INNER_SCROLLER_ROUTES = ['/grid', '/timeline'];
type Model = 'shell' | 'overlay' | 'inner-scroller';
const modelOf = (path: string): Model =>
  OVERLAY_ROUTES.includes(path) ? 'overlay' : INNER_SCROLLER_ROUTES.includes(path) ? 'inner-scroller' : 'shell';

function rulesFor(selectorPart: string): string[] {
  return [...pages.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.includes(selectorPart)).map((m) => m[2]!);
}

describe('every route keeps its last row clear of the SOS dock', () => {
  it('lists the router routes, including the two that lost clearance before', () => {
    expect(routePaths.length).toBeGreaterThan(20);
    expect(routePaths).toEqual(expect.arrayContaining(['/cards', '/picks', '/festival-mode', '/caught', '/grid', '/map']));
  });

  it('gives every route a clearance model, and every named exception is a real route', () => {
    for (const path of [...OVERLAY_ROUTES, ...INNER_SCROLLER_ROUTES]) expect(routePaths).toContain(path);
    for (const path of routePaths) expect(['shell', 'overlay', 'inner-scroller']).toContain(modelOf(path));
  });

  it.each(routePaths)('%s: its scroll model reserves the dock band', (path) => {
    const model = modelOf(path);
    if (model === 'shell') {
      expect(pages).toMatch(/\n\.main-content \{[^}]*margin-bottom: var\(--sos-band-h, 0px\);/);
    } else if (model === 'inner-scroller') {
      expect(pages).toMatch(/\.timeline-view \[data-scroll-sentinel\] \{[^}]*padding-bottom: var\(--sos-band-h, 0px\);/);
    } else {
      expect(pages).toMatch(/\.main-content:has\(\.map-page\) \{[^}]*margin-bottom: 0;/);
    }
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
