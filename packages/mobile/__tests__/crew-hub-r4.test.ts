import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew hub design sweep round 4', () => {
  it('lets the create form own its failure message (R4-64)', () => {
    const form = read('components/CreateCrewForm.tsx');
    expect(form).toContain('setError(null)');
  });

  it('names the join field by its visible label, apart from the Join button (R4-76, R6-64)', () => {
    const view = read('components/crew/CrewNoCrewView.tsx');
    expect(view).toContain('accessibilityLabel="Invite code or link"');
    expect(view).not.toContain('accessibilityLabel="Invite code"');
  });

  it('keeps a stale line, ticking clock and readable time in the activity feed (R4-72, R4-73)', () => {
    const feed = read('components/CrewActivity.tsx');
    expect(feed).toContain('useNow(60_000)');
    expect(feed).toContain("Couldn&apos;t refresh activity");
    expect(feed).not.toContain("typeStyle('micro')");
  });

  it('announces the crew notice once per platform (R4-74)', () => {
    expect(read('app/(tabs)/crew.tsx')).toContain("if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility");
  });

  it('hides the invite label from screen readers (R4-75)', () => {
    expect(read('components/crew/CrewMembersTab.tsx')).toContain('importantForAccessibility="no-hide-descendants"');
  });

  it('says claimed when packing is claimed (R4-121)', () => {
    expect(read('components/crew/CrewPlanTab.tsx')).toContain('>All claimed<');
  });
});
