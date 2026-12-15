import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const INK = 'inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent)';

describe('mobile contrast design sweep round 3 source guards', () => {
  it.each(['app/picks-image.tsx', 'components/CrewCheckIn.tsx', 'components/InboxBell.tsx'])(
    '%s picks ink for the aqua fill and never pairs it with raw onAccent',
    (file) => {
      const src = read(file);
      expect(src).toContain(INK);
      expect(src).not.toMatch(/color: ?\{?t\.colors\.text\.onAccent/);
    },
  );

  it('stage header text is contrast-fixed while dot and border keep the raw colour', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).toContain('color: ensureStageTextContrast(stageColor, t.colors.bg.primary)');
    expect(src).toContain('backgroundColor: stageColor');
  });

  it('Skeleton fills from skeleton tokens and animates colour, not opacity', () => {
    const src = read('components/Skeleton.tsx');
    expect(src).toContain('interpolateColor(progress.value, [0, 1], [base, hi])');
    expect(src).not.toContain('bg.secondary');
    expect(src).not.toContain('opacity.value');
  });
});
