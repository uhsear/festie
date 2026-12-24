import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('timeline and grid a11y', () => {
  const grid = read('app/grid.tsx');
  const timeline = read('components/TimelineView.tsx');

  it('grid body and gutter clear the bottom inset and the header grows with font scale', () => {
    expect(grid).toContain('contentContainerStyle={{ paddingBottom: bodyPadBottom }}');
    expect(grid).toContain('height: totalH + bodyPadBottom');
    expect(grid).toContain('Math.ceil(HEADER_H * textScale)');
  });

  it('grid cell label speaks the pick label and guards a missing end time', () => {
    expect(grid).toContain('PRIORITY_SYMBOLS[pick].label');
    expect(grid).not.toContain("', ' + pick");
    expect(grid).toContain('set.endTime ? formatTime(set.endTime) : undefined');
  });

  it('timeline label guards a missing end time', () => {
    expect(timeline).toContain("s.endTime ? ` to ${formatTime(s.endTime)}`");
  });

  it('stage dots have a 44pt target', () => {
    expect(timeline).toMatch(/dotTarget: \{\s*minWidth: 44,\s*minHeight: 44/);
  });

  it('crew count texts honor the font cap', () => {
    expect(timeline).toContain('styles.crewCount} maxFontSizeMultiplier={MAX_FONT_SCALE}');
    expect(grid).toContain('styles.overlapCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crew.total}');
  });

  it('lock screen button label comes from COPY', () => {
    expect(grid).not.toContain('accessibilityLabel="Lock screen image"');
    expect(grid).toContain('COPY.grid.lockScreenImageA11y');
  });
});
