import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('P7b phase band and map shortcuts', () => {
  it('PhaseHomeActions renders the shared home actions and has no /find route', () => {
    const src = read('components/PhaseHomeActions.tsx');
    expect(src).toContain('HomeAction');
    expect(src).not.toContain("'/find'");
  });
  it('Lineup shows the band whenever there are home actions and has no /find route', () => {
    const src = read('app/(tabs)/index.tsx');
    expect(src).toContain('homeActions.length > 0');
    expect(src).not.toContain("'/find'");
  });
  it('Lineup leaves the Wrap to the archived banner and keeps every other shortcut', () => {
    const [, keep] = /const homeActions = getHomeActions\([^)]*\)\.filter\(\s*(\(a\) => [^\n]*),\n/.exec(read('app/(tabs)/index.tsx'))!;
    const shown = (readOnly: boolean) =>
      [{ key: 'wrap' }, { key: 'settle' }].filter(new Function('readOnly', `return ${keep}`)(readOnly)).map((a) => a.key);
    expect(shown(true)).toEqual(['settle']);
    expect(shown(false)).toEqual(['wrap', 'settle']);
  });
  it('festival-mode has no /find route', () => {
    expect(read('app/festival-mode.tsx')).not.toContain("'/find'");
  });
  it('map links switch to the Map tab instead of pushing a second tab stack', () => {
    expect(read('components/PhaseHomeActions.tsx')).toContain("href: '/(tabs)/map'");
    for (const p of ['app/festival-mode.tsx', 'app/(tabs)/crew.tsx']) {
      expect(read(p)).not.toContain("router.push('/map')");
    }
    expect(read('app/festival-mode.tsx')).toContain("router.navigate('/(tabs)/map')");
  });
});
