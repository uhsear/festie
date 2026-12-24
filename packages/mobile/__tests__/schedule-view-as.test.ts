import { read } from './read-source';


describe('t55 mobile schedule', () => {
  const chip = read('components/ClashChip.tsx');
  it('ClashChip navigates to Picks itself and shows No clashes', () => {
    expect(chip).toContain('COPY.clash.none');
    expect(chip).toContain("show: 'clashes'");
    expect(chip).toContain('/(tabs)/picks');
    expect(chip).not.toMatch(/interface ClashChipProps \{[^}]*onPress/);
  });
  it('index and grid wire View as and clear it with the other filters', () => {
    // The Schedule tab reads only the target, and no roster hook, so a crew mate's pick does not redraw it.
    expect(read('app/(tabs)/index.tsx')).toContain('useViewAsTarget(');
    expect(read('app/(tabs)/index.tsx')).not.toMatch(/\b(usePicks|useViewAs|useCrew)\(/);
    expect(read('app/grid.tsx')).toContain('useViewAs(');
    expect(read('app/(tabs)/index.tsx')).toMatch(/clearAllFilters = useCallback\(\(\) => \{\s*haptics\.select\(\);\s*clearScheduleFilters\(\);/);
    expect(read('app/grid.tsx')).toContain('onClearAll={() => clearScheduleFilters()}');
  });
  it('Timeline and grid pass picked and drop the jump-to-clash code', () => {
    for (const rel of ['components/TimelineView.tsx', 'app/grid.tsx']) {
      const src = read(rel);
      expect(src).toContain('picked=');
      expect(src).not.toContain('pickClashTarget');
      expect(src).not.toContain('showFirstClash');
    }
  });
  it('picks reads show and announces the clash count', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('useLocalSearchParams');
    expect(src).toContain('announceForAccessibility');
  });
});
