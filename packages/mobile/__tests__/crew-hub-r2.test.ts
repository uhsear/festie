import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew hub design sweep round 2', () => {
  it('shows the faces row on Find below SOS, not on Members (R2-40)', () => {
    const find = read('components/crew/CrewFindTab.tsx');
    expect(find.indexOf('<CrewFacesRow />')).toBeGreaterThan(find.indexOf('<CrewSos'));
    expect(read('components/crew/CrewMembersTab.tsx')).not.toContain('CrewFacesRow');
  });

  it('announces the no-crew error to screen readers (R2-42)', () => {
    const src = read('components/crew/CrewNoCrewView.tsx');
    // LiveText sets role alert and announces on iOS; the assertive live region stays for TalkBack.
    expect(src).toContain('<LiveText style={styles.error} accessibilityLiveRegion="assertive"');
  });

  it('falls back to the username before a generic member label (R2-46)', () => {
    expect(read('components/crew/CrewMembersTab.tsx')).toContain('crewMemberLabel(item)');
    const crew = read('app/(tabs)/crew.tsx');
    expect(crew).not.toContain("member.name || 'this member'");
    expect(crew).toContain('memberName(member');
  });

  it('announces the owner once and keeps admin jargon out of labels (R2-47, R2-54)', () => {
    const members = read('components/crew/CrewMembersTab.tsx');
    expect(members).not.toContain('accessibilityLabel="Owner"');
    expect(members).not.toMatch(/accessibilityLabel="[^"]*force-add/i);
  });

  it('reports a failed crew switch instead of swallowing it (R2-51)', () => {
    const sheet = read('components/CrewSwitcherSheet.tsx');
    expect(sheet).not.toContain('selectCrew(id).catch(() => {})');
    expect(sheet).toContain('crewCopy.selectFailed');
  });

  it('uses a straight apostrophe in the overlap error (R2-55)', () => {
    expect(read('app/(tabs)/crew.tsx')).not.toContain('’');
  });
});
