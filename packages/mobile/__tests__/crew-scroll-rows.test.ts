import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew horizontal rows fit or hint that they scroll', () => {
  it('CrewTabBar shares the fit-or-fade pattern: tight tabs that grow, EndFade when they overflow', () => {
    const src = read('components/CrewTabBar.tsx');
    expect(src).toContain('useScrollMore()');
    expect(src).toContain('<EndFade visible={more} chevron />');
    expect(src).toContain('<EndFade side="left" visible={less} chevron />');
    expect(src).toMatch(/tab: \{\s*flexGrow: 1,/);
  });

  it('CrewTabBar badges lie over the pill, inside the padding that the scroll view does not clip', () => {
    const src = read('components/CrewTabBar.tsx');
    expect(src).toMatch(/countBadge: \{\s*position: 'absolute',\s*top: -6,\s*right: -2,[^}]*backgroundColor: t\.colors\.bg\.primary/);
    expect(src).toMatch(/dotBadge: \{\s*position: 'absolute',\s*top: 2,\s*right: 2,/);
    expect(src).toMatch(/bar: \{[^}]*paddingVertical: t\.spacing\[2\]/);
  });

  it('CrewFacesRow gaps leave four 80dp faces inside a 361dp row and fade when more exist', () => {
    const src = read('components/crew/CrewFacesRow.tsx');
    expect(src).toContain('row: { gap: t.spacing[2] }');
    expect(src).toContain('width: 80');
    expect(src).toContain('<EndFade visible={more}');
  });

  it('Settle up switch wraps under its label and shrinks with the page instead of running off it', () => {
    const src = read('components/CrewExpenses.tsx');
    expect(src).toMatch(/ledgerHeader: \{\s*flexDirection: 'row',\s*flexWrap: 'wrap',/);
    expect(src).toMatch(/settleToggle: \{\s*flexGrow: 1,\s*flexShrink: 1,/);
    expect(read('components/SegmentedControl.tsx')).toMatch(/segmentSlot: \{\s*flexGrow: 1,\s*flexShrink: 1,/);
  });

  it('Settle up switch takes its own row at large text, and both switches turn into chips that wrap, so no word breaks', () => {
    const src = read('components/CrewExpenses.tsx');
    expect(src).toContain('style={[styles.settleToggle, largeText && styles.settleToggleLarge]}');
    expect(src).toMatch(/settleToggleLarge: \{\s*flexBasis: '100%',\s*maxWidth: '100%',/);
    const switches = src.match(/<SegmentedControl [^\n]*/g)!;
    expect(switches).toHaveLength(2);
    for (const one of switches) expect(one).toMatch(/ wrap \/>$/);
    expect(read('components/SegmentedControl.tsx')).toMatch(/chips: \{\s*flexDirection: 'row',\s*flexWrap: 'wrap',/);
  });

  it('EndFade draws from tokens only and never intercepts touches', () => {
    const src = read('components/EndFade.tsx');
    expect(src).toContain('pointerEvents="none"');
    expect(src).toContain('t.colors.bg.primary');
  });
});
