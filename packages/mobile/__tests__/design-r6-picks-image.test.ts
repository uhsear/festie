import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '../app/picks-image.tsx'), 'utf8');

describe('design r6 picks image', () => {
  it('says picks left off for no set time under the Story and Print preview too', () => {
    expect(src).toContain('const untimedText');
    expect(src).toContain('{!lockscreen && ready && untimedText ? (');
    expect(src).not.toContain('Format: ');
  });

  it('names the Dark/Light control Colours and the glow switch Glow', () => {
    expect(src).toContain('accessibilityLabel="Colours"');
    expect(src).not.toContain('accessibilityLabel="Style"');
    expect(src).toContain("heading('Colours')");
    expect(src).toContain("switchRow('Glow', lockStyle === 'poster'");
  });

  it('uses one term, Lock screen, for the shape', () => {
    expect(src).not.toContain("label: 'Wallpaper'");
  });
});
