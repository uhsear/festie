// WCAG 2.5.7: every drag gesture keeps a single-pointer alternative.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, it, expect } from 'vitest';

const components = join(__dirname, '..');
const srcRoot = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(components, rel), 'utf8');

// Files that own a draggable sheet. IOSInstallDrawer reaches useSheetDrag through ui/Sheet, whose header holds the Close button.
const CHECKED_DRAWERS = ['features/DetailPanel.tsx', 'ui/Sheet.tsx'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('drag gestures keep a button alternative', () => {
  it('set detail sheet has a Close button and an Expand and Collapse button', () => {
    const src = read('features/DetailPanel.tsx');
    expect(src).toContain('useSheetDrag(');
    expect(src).toContain('label="Close detail panel"');
    expect(src).toContain("'Collapse set details' : 'Expand set details'");
  });

  it('shared Sheet has a Close button, and the install drawer uses it', () => {
    const sheet = read('ui/Sheet.tsx');
    expect(sheet).toContain('useSheetDrag(');
    expect(sheet).toContain('label="Close"');
    const install = read('features/IOSInstallDrawer.tsx');
    expect(install).toContain("import Sheet from '../ui/Sheet'");
    expect(install).toContain('onCloseClick');
  });

  it('every file that makes a sheet draggable is checked above', () => {
    const found = sourceFiles(srcRoot)
      .filter((f) => !f.endsWith('useSheetDrag.ts') && readFileSync(f, 'utf8').includes('useSheetDrag('))
      .map((f) => relative(components, f).split(sep).join('/'));
    expect(found.sort()).toEqual([...CHECKED_DRAWERS].sort());
  });

  it('no other drawer library brings its own drag', () => {
    const drawers = sourceFiles(srcRoot).filter((f) => /from 'vaul'|Drawer\.Root/.test(readFileSync(f, 'utf8')));
    expect(drawers).toEqual([]);
  });
});
