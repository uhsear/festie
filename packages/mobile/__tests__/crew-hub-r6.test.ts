import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const screen = read('app/(tabs)/crew.tsx');
const members = read('components/crew/CrewMembersTab.tsx');

describe('crew hub design sweep round 6', () => {
  it('lifts Find, Plan and Money fields above the Android keyboard (R6-56)', () => {
    expect(read('hooks/useKeyboardScrollInset.ts')).toContain('useKeyboardInset');
    for (const name of ['Find', 'Plan', 'Money']) {
      const tab = read(`components/crew/Crew${name}Tab.tsx`);
      expect(tab).toContain('useKeyboardScrollInset(');
      expect(tab).toContain('height: keyboardInset');
    }
  });

  it('hides owner and leave actions on an archived festival (R6-57)', () => {
    expect(screen).toContain('useFestivalReadOnly()');
    expect(screen.match(/readOnly=\{readOnly\}/g)?.length).toBe(3);
    expect(members).toContain('isOwner && !readOnly && !rowIsOwner');
    expect(members).toContain('{readOnly ? null : (');
  });

  it('passes the hook error to the load-error card and shows a stale row (R6-58)', () => {
    expect(screen).toContain('error: activeCrewError, stale');
    expect(screen).toContain('<CrewLoadErrorState error={activeCrewError}');
    expect(screen).toContain('Showing saved data.');
  });

  it('reports a failed crew action in an alert beside the tap (R6-59)', () => {
    expect(screen).toContain('const reportFailure');
    for (const title of ["Couldn't remove member", "Couldn't transfer ownership", "Couldn't leave crew", "Couldn't delete crew"]) {
      expect(screen).toContain(`reportFailure("${title}"`);
    }
  });

  it('renders (you) as a sibling of the truncated name (R6-61)', () => {
    expect(members).not.toContain("' (you)'");
    expect(members).toContain('>(you)</Text>');
  });
});
