// WCAG 2.5.7: every drag gesture keeps a single-pointer alternative.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, it, expect } from 'vitest';

const root = join(__dirname, '..');

const DRAG_CALLS = ['Gesture.Pan(', 'usePanGesture(', 'PanResponder.create('];

// Files allowed to make a drag call. Add a file here only with its button alternative.
const PAN_ALLOWED: string[] = [
  'components/SheetShell.tsx', // the X at the top right
  'components/map/MapDock.tsx', // a tap on the handle, and the X of the card
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('mobile drag alternatives', () => {
  it('set sheet keeps a Close button', () => {
    const src = readFileSync(join(root, 'app/set/[setId].tsx'), 'utf8');
    expect(src).toContain('<CloseButton onPress={dismiss}');
  });

  it('every SheetShell keeps an X that closes it', () => {
    const src = readFileSync(join(root, 'components/SheetShell.tsx'), 'utf8');
    expect(src).toMatch(/<AppPressable\s+style=\{styles\.close\}\s+onPress=\{onClose\}/);
  });

  it('no unlisted drag usage', () => {
    const found = [...sourceFiles(join(root, 'app')), ...sourceFiles(join(root, 'components'))]
      .filter((f) => DRAG_CALLS.some((call) => readFileSync(f, 'utf8').includes(call)))
      .map((f) => relative(root, f).split(sep).join('/'));
    expect(found.sort()).toEqual([...PAN_ALLOWED].sort());
  });
});
