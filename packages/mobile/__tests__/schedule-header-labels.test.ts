import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('t11 schedule header labels', () => {
  it('schedule tab makes the title the festival switcher and drops unlabelled icons', () => {
    const src = read('app/(tabs)/index.tsx');
    expect(src).toContain('onTitlePress={() => setPickingFestival(true)}');
    expect(src).not.toContain('name="swap-horizontal"');
    expect(src).not.toContain('name="navigate-circle-outline"');
  });
  it('ScreenHeader supports a pressable title and keeps DisplayWords', () => {
    const src = read('components/ScreenHeader.tsx');
    expect(src).toContain('onTitlePress');
    expect(src).toContain('<DisplayWords');
  });
  it('ScreenHeader draws no icon but its own chevrons, and the screens pass none', () => {
    const src = read('components/ScreenHeader.tsx');
    expect(src).not.toContain('name={icon}');
    expect(src.match(/<Ionicons[^>]*?name="[^"]+"/g)).toEqual([
      '<Ionicons name="chevron-back"',
      '<Ionicons name="chevron-down"',
    ]);
    for (const [tab, title, uses] of [
      ['index', 'title={currentFestival.name}', 1],
      ['index', 'title="Choose a festival"', 1],
      ['crew', 'title={crew.name}', 1],
      ['map', 'title="Map"', 2],
    ] as const) {
      const props = read(`app/(tabs)/${tab}.tsx`).split(title).slice(1).map((rest) => rest.split('>')[0]);
      expect(props, title).toHaveLength(uses);
      for (const text of props) expect(text, title).not.toContain('icon=');
    }
  });
});
