import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('crew UX sweep guards', () => {
  it('meeting-point form blocks a picked day with no time and toasts save failures in formOnly mode', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain('(dayIndex === null || !!time)');
    expect(src).toContain('crewFormCopy.meetingPoint.needsTime');
    expect(src).toMatch(/if \(formOnly\) \{\s*useUIStore\s*\.getState\(\)\s*\.showToast\(useCrewStore\.getState\(\)\.error/);
  });
  it('invite screen toasts the already-joined outcome and clears stale errors', () => {
    const src = read('app/join/[code].tsx');
    expect(src).toContain("showToast(`You're already in ${outcome.crew.name}`");
    expect(src).not.toContain('AccessibilityInfo');
    expect(src).toMatch(/useEffect\(\(\) => \{\s*setError\(null\);/);
  });
  it('the header has no count and the Members tab prints memberCountLabel', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toContain(
      'const headerSubtitle = crewFestival ? festivalLabel(crewFestival, festivals) : memberCountLabel(members.length, crew.maxMembers);',
    );
    expect(src).not.toContain('countText');
    expect(read('components/crew/CrewMembersTab.tsx')).toContain('{memberCountLabel(members.length, crew.maxMembers)}');
  });
  it('crew tab clears a stale store error on focus', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toMatch(/useCallback\(\(\) => \{[^}]*?setError\(null\);\s*if \(sectionsFailed\)/s);
  });
  it('settle-up shows toasts for payment and reminder, not an Alert', () => {
    const src = read('components/CrewExpenses.tsx');
    expect(src).toContain("writeOutcomeMessage(outcome, 'Payment recorded')");
    expect(src).not.toContain("Alert.alert('Not sent yet'");
    expect(src).toContain('`Reminder sent to ${s.fromName}.`');
    expect(src).not.toContain('announceForAccessibility(`Reminder sent');
  });
  it('settle-up Remind shows Reminded today and cannot fire twice at once', () => {
    const src = read('components/CrewExpenses.tsx');
    expect(src).toContain('remindedUserIdsToday(remindedOn, crewId)');
    expect(src).toContain("'Reminded today'");
    expect(src).toContain('if (remindingRef.current || remindedUserIds.has(s.fromUserId)) return;');
  });
  it('guest crew plan offers sign in and create account', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).toContain("setReturnTo('/crew-plan')");
    expect(src).toContain("'/(auth)/login'");
    expect(src).toContain("'/(auth)/register'");
  });
  it('crew plan pluralises members and falls back for whereabouts with no status', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).toContain('memberCountLabel(hub.memberCount)');
    expect(src).not.toContain('hub.memberCount} members');
    expect(src).toContain('whereaboutLine(w)');
    expect(read('../shared/src/utils/dayOf.ts')).toContain("w.statusLabel ?? 'Location shared'");
  });
  it('suggestion strip and Home Base card wrap long text', () => {
    expect(read('components/CrewSuggestionStrip.tsx')).toMatch(/styles\.artist\} numberOfLines=\{2\}/);
    expect(read('components/CrewSuggestionStrip.tsx')).toMatch(/titleRow: \{\s*flexDirection: 'row',\s*flexWrap: 'wrap'/);
    expect(read('components/CrewHomeBase.tsx')).toContain('styles.cardLocation} numberOfLines={3}');
  });
  it('suggestion strip wraps the going summary instead of ellipsizing it', () => {
    expect(read('components/CrewSuggestionStrip.tsx')).toMatch(/<Text style=\{styles\.going\} maxFontSizeMultiplier/);
  });
  it('confirm and alert copy: Make owner, mapped nudge error, shared end-poll copy, reform without a zero', () => {
    const crew = read('app/(tabs)/crew.tsx');
    expect(crew).toContain("text: 'Make owner'");
    expect(crew).not.toContain("text: 'Transfer'");
    expect(crew).toContain('invited > 0');
    expect(crew).toContain('Share the invite link with the other ${invited} to bring them across.');
    const polls = read('components/CrewPolls.tsx');
    expect(polls).toContain("mapErrorToUserMessage(err, 'Try again in a moment.')");
    expect(polls).toContain('crewCopy.endPoll(isSchedule)');
  });
});
