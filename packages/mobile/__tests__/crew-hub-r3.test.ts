import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew hub design sweep round 3', () => {
  it('keeps past crews at full contrast and labels them in words (R3-52)', () => {
    const sheet = read('components/CrewSwitcherSheet.tsx');
    expect(sheet).not.toContain('opacity: 0.6');
    expect(sheet).toContain('· Past');
  });

  it('starts accessibility labels with the visible text (R3-53)', () => {
    const members = read('components/crew/CrewMembersTab.tsx');
    expect(members).not.toContain('accessibilityLabel="Regenerate invite code"');
    expect(members).not.toContain('accessibilityLabel="Save crew totem"');
    expect(read('components/crew/CrewNoCrewView.tsx')).not.toContain('Join crew by code');
    const plan = read('components/crew/CrewPlanTab.tsx');
    expect(plan).not.toContain("accessibilityLabel=\"View your crew's plan\"");
    expect(plan).not.toContain('crew-action-overlap');
    expect(plan).toContain('accessibilityLabel="Compare schedules"');
  });

  it('shows activity loading, error and busy states instead of swallowing failures (R3-54, R3-55)', () => {
    const feed = read('components/CrewActivity.tsx');
    expect(feed).not.toContain('.catch(() => {})');
    expect(feed).toContain("Couldn&apos;t load activity");
    expect(feed).toContain('loading={olderState');
    expect(feed).toContain('label="Show on map"');
  });

  it('adds an Android keyboard inset to crew inputs and no longer claims both platforms (R3-56)', () => {
    expect(read('hooks/useKeyboardInset.ts')).toContain("Platform.OS !== 'android'");
    for (const f of ['components/crew/CrewMembersTab.tsx', 'components/crew/CrewNoCrewView.tsx', 'components/KeyboardAvoidingRoot.tsx']) {
      expect(read(f)).toContain('useKeyboardInset');
    }
    expect(read('app/(tabs)/crew.tsx')).not.toContain('handles both');
  });

  it('shows join-code errors under the Join input (R3-57)', () => {
    const view = read('components/crew/CrewNoCrewView.tsx');
    const input = view.indexOf('accessibilityLabel="Invite code or link"');
    expect(input).toBeGreaterThan(-1);
    expect(view.indexOf('{joinError}')).toBeGreaterThan(input);
  });

  it('uses shared crew copy for badges and common errors (R3-58, R3-59)', () => {
    expect(read('components/CrewTabBar.tsx')).toContain('crewCopy.tabBadgeOpen');
    expect(read('app/(tabs)/crew.tsx')).toContain('crewCopy.badInviteCode');
    expect(read('components/CrewActivity.tsx')).toContain('crewCopy.activityActor');
  });

  it('wires the lineup button with a busy state and a failure toast (R3-65)', () => {
    const join = read('app/join/[code].tsx');
    expect(join).toContain('loading={lineupBusy}');
    expect(join).not.toContain('.catch(() => {})');
  });

  it('uses Button instead of the hand-rolled outline style (R3-67)', () => {
    expect(read('components/crew/styles.ts')).not.toContain('outlineButton');
    expect(read('components/crew/CrewInviteCard.tsx')).not.toContain('TouchableOpacity');
    expect(read('app/(tabs)/crew.tsx')).toContain('accessible accessibilityLabel={`Crew totem');
  });
});
