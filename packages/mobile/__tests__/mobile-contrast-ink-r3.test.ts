import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const INK = 'inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent)';

describe('mobile contrast design sweep round 3 source guards', () => {
  // Save image draws its aqua fill through the shared Button, so the ink is checked there.
  it.each(['components/Button.tsx', 'components/ClashCards.tsx', 'components/CrewCheckIn.tsx'])('%s picks ink for the aqua fill', (file) => {
    expect(read(file)).toContain(INK);
  });

  it.each(['app/picks-image.tsx', 'components/ClashCards.tsx', 'components/CrewCheckIn.tsx'])('%s never pairs the aqua fill with raw onAccent', (file) => {
    expect(read(file)).not.toMatch(/color: ?\{?t\.colors\.text\.onAccent/);
  });

  it('stage header text is contrast-fixed while dot and border keep the raw colour', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).toContain('color: ensureStageTextContrast(stageColor, t.colors.bg.sticky)');
    expect(src).toContain('backgroundColor: stageColor');
  });

  it('Skeleton fills from skeleton tokens and animates colour, not opacity', () => {
    const src = read('components/Skeleton.tsx');
    expect(src).toContain('interpolateColor(progress.value, [0, 1], [base, hi])');
    expect(src).not.toContain('bg.secondary');
    expect(src).not.toContain('opacity.value');
  });
});
