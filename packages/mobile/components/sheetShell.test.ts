import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guard: mobile tests run in plain node with no RN render harness.
const src = readFileSync(join(__dirname, 'SheetShell.tsx'), 'utf8');

describe('SheetShell', () => {
  it('gives the grabber close button a pressed state and keeps its label and role', () => {
    expect(src).toMatch(/<AppPressable\s+style=\{styles\.grabberHit\}[\s\S]*?accessibilityRole="button"[\s\S]*?accessibilityLabel=\{backdropLabel\}/);
  });
  it('keeps the scrim bare and hidden from screen readers', () => {
    expect(src).toContain('<Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />');
  });
});
