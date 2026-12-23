import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

const pressableFiles = [
  'app/(tabs)/crew.tsx',
  'components/crew/CrewMembersTab.tsx',
  'components/crew/CrewPlanTab.tsx',
  'components/CrewActivity.tsx',
  'components/CreateCrewForm.tsx',
  'components/CrewSwitcherSheet.tsx',
  'components/crew/MemberSafetySheet.tsx',
];

describe('crew hub design sweep r5', () => {
  it.each(pressableFiles)('%s uses AppPressable, not TouchableOpacity or bare Pressable', (file) => {
    const src = read(file);
    expect(src).not.toMatch(/TouchableOpacity|<Pressable\b/);
    // The crew screen itself has no touchable of its own any more; its parts below do.
    if (file.startsWith('components/')) expect(src).toContain('AppPressable');
    else expect(src).not.toMatch(/<(?:AppPressable|Touchable\w*)\b/);
  });

  it('dismisses an action error instead of reloading the crew', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toContain('useCrewStore.getState().setError(null)');
    expect(src).toContain('if (sectionLoadError) reloadCrewSections();');
  });

  it('names the totem emoji in the chip label', () => {
    expect(read('app/(tabs)/crew.tsx')).toContain('[crew.totem_emoji, crew.totem_name].filter(Boolean)');
  });

  it('lifts the early-return states above the iOS tab bar', () => {
    const crew = read('app/(tabs)/crew.tsx');
    for (const tag of ['CrewGuestState', 'CrewJoiningState', 'CrewLoadingState']) {
      expect(crew).toMatch(new RegExp(`<${tag}[^>]*tabBodyStyle=\\{tabBodyStyle\\}`));
      expect(read(`components/crew/${tag}.tsx`)).toContain('[styles.screen, tabBodyStyle]');
    }
  });

  it('gives every crew hub alert a live region for TalkBack', () => {
    for (const file of ['app/join/[code].tsx', 'components/InviteCard.tsx', 'components/CrewActivity.tsx', 'components/CrewSwitcherSheet.tsx']) {
      const src = read(file);
      const alerts = src.match(/accessibilityRole="alert"/g)?.length ?? 0;
      const live = src.match(/accessibilityRole="alert"[^>]*accessibilityLiveRegion=/g)?.length ?? 0;
      expect(live, file).toBe(alerts);
    }
  });

  it('labels the create field visibly and reports busy through state', () => {
    const src = read('components/CreateCrewForm.tsx');
    expect(src).toMatch(/Crew name\s*<\/Text>/);
    expect(src).toContain('loadingLabel="Creating…"');
    expect(src).not.toContain('accessibilityLabel="Create crew"');
  });

  it('uses checked state on report reason radios', () => {
    const src = read('components/crew/MemberSafetySheet.tsx');
    expect(src).toContain('checked: reason === r');
    expect(src).not.toContain('selected: reason === r');
  });
});
