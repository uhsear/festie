import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '../app/picks-image.tsx'), 'utf8');

describe('design r6 picks image', () => {
  it('says picks left off for no set time under the Story and Print preview too', () => {
    expect(src).toContain('const untimedText');
    expect(src).toContain('`Format: ${SHAPE_OPTIONS.find((o) => o.value === shape)?.label}`, untimedText');
  });

  it('names the theme control Theme and the Plain/Glow control Look', () => {
    expect(src).toContain('accessibilityLabel="Theme"');
    expect(src).not.toContain('accessibilityLabel="Style"');
    expect(src).toContain("heading('Theme')");
  });

  it('uses one term, Lock screen, for the shape', () => {
    expect(src).not.toContain("label: 'Wallpaper'");
  });
});
