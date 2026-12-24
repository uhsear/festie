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

  it('names the Dark/Light control Colours and the flag switch Flag', () => {
    expect(src).toContain('accessibilityLabel="Colours"');
    expect(src).not.toContain('accessibilityLabel="Style"');
    expect(src).toContain("heading('Colours')");
    expect(src).toContain("switchRow('Flag', lockStyle === 'poster'");
  });

  it('keeps the full-size preview below the status bar while a top bar zeroes the inset', () => {
    expect(src).toContain('Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0)');
    expect(src).toContain('contentContainerStyle={{ paddingTop: modalTop }}');
    expect(src).toContain('{ top: modalTop + 8 }');
    expect(src).not.toContain('insets.top + 8');
  });

  it('uses one term, Lock screen, for the shape', () => {
    expect(src).not.toContain("label: 'Wallpaper'");
  });
});
