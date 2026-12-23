// Source-level guards for the schedule/lineup consistency fixes. Mobile vitest
// runs in plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';


describe('Grid', () => {
  const src = read('app/grid.tsx');

  it('renders the TBA list under the grid on a day that also has timed sets', () => {
    expect(src.match(/<TBASection/g)).toHaveLength(2);
    expect(src).toMatch(/untimedSets\.length > 0 \|\| lineupHasRows \? \(\s*<ScrollView style=\{styles\.tbaWrap\}/);
  });

  it('lets guests pick: canPick comes from useCanPick, not the signed-in user', () => {
    expect(src).toContain('useCanPick()');
    expect(src).not.toContain('canPick={!!user}');
    expect(src).not.toContain('handleMenuPick');
  });

  it('clears every filter but the search, and lists other-day matches, from the search empty state', () => {
    expect(src).toContain("onAction: hidden ? () => clearScheduleFilters({ keepSearch: true }) : () => setSearchQuery('')");
    expect(src).toContain('searchOtherDays(allSets, searchQuery, selectedDay, stages)');
    expect(src).toContain('searchEmptyCopy(searchQuery, dayLabel, otherDayGroups.length > 0, hidden)');
    expect(src).toContain('{otherDayMatches}');
  });

  it('lists other-day matches when only TBA sets match today, not only when nothing does', () => {
    const tbaOnly = src.slice(src.indexOf('if (untimedSets.length > 0) {'), src.indexOf('if (lineupReplacesEmptyState('));
    expect(tbaOnly).toContain('{otherDayMatches}');
  });

  it('counts a TBA act that a filter hides as hidden, not as missing from the lineup', () => {
    expect(src).toContain('searchHiddenByFilters(getCurrentDaySets(), searchQuery, stages)');
  });

  it('re-centres on now after a day switch and offers Jump to now', () => {
    expect(src).toMatch(/didAutoScroll\.current = false;\s*\}, \[selectedDay\]\)/);
    expect(src).toContain('COPY.jumpToNow.label');
    expect(src).toContain('CONCEPT_IONICON.jumpToNow');
  });
});

describe('useQuickPick', () => {
  const src = read('hooks/useQuickPick.ts');

  it('saves a guest or profile-less pick instead of redirecting', () => {
    expect(src).not.toContain('/(auth)/login');
    expect(src).not.toContain('currentProfile');
  });

  it('clears with Undo and toasts a failed save', () => {
    expect(src).toContain('usePickClear(undoNotifier)');
    expect(src).toContain('haptics.warning()');
    expect(src).toContain("Couldn't save your pick. Try again.");
  });
});

describe('Set deep link', () => {
  const src = read('app/set/[setId].tsx');

  it('tells a network error from a missing set and can retry', () => {
    expect(src).toContain('classifySetLinkError(err)');
    expect(src).toContain('title={SET_SHEET_COPY.setLink[resolveFailure].title}');
    expect(src).toContain('message={SET_SHEET_COPY.setLink[resolveFailure].message}');
    expect(src).toContain("resolveFailure === 'offline' ? 'offline' : 'loadError'");
    expect(src).toMatch(/resolveTried\.current = false;[\s\S]*setResolveAttempt\(\(n\) => n \+ 1\)/);
    expect(src).toContain('resolveAttempt]');
    expect(src).toContain('title={SET_SHEET_COPY.setLink.gone.title}');
  });
});

describe('Now & Next screen', () => {
  const src = read('app/festival-mode.tsx');

  it('shows loading and a retryable error before "No festival selected"', () => {
    expect(src).toContain('festivalLoadState(');
    expect(src).toContain('<FestivalModeSkeleton />');
    expect(src).toContain('accessibilityLabel={`Loading ${COPY.nowNext.name}`}');
    expect(src).toContain('COPY.festivalLoad.errorTitle');
    expect(src).toContain('COPY.festivalLoad.retry');
  });

  it('has a confirm-gated SOS button for a crew member before the festival ends', () => {
    expect(src).toContain('<SosControl');
    expect(src).not.toContain('useSosRaise(');
    expect(src).toMatch(/currentFestival && !after/);
  });

  it('uses the same wording as web for the lineup button', () => {
    expect(read('components/NowSurface.tsx')).toContain('label="Browse the lineup"');
  });
});

describe('Artist names on Now/Next surfaces', () => {
  it('wrap to two lines', () => {
    expect(read('components/NowNextStrip.tsx')).toMatch(/styles\.artist\} numberOfLines=\{2\}/);
    expect(read('components/CaughtNowCard.tsx')).toMatch(/styles\.artist\} numberOfLines=\{2\}/);
  });
});

describe('Festival picker', () => {
  it('uses the shared title and load-failure state', () => {
    expect(read('app/(tabs)/index.tsx')).toContain('title="Choose a festival"');
    const list = read('components/FestivalList.tsx');
    expect(list).toContain('COPY.festivalLoad.errorTitle');
    expect(list).toContain('<LoadErrorState');
  });
});
