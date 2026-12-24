import type { FestivalSet, Stage } from '@festie/shared/types';
import { searchEmptyCopy, searchHiddenByFilters, splitDaySets } from '@festie/shared/utils';
import { read } from './read-source';


describe('T17 mobile Schedule tab', () => {
  const index = read('app/(tabs)/index.tsx');

  it('reads My picks from the shared store, not local state', () => {
    expect(index).not.toMatch(/\[onlyMine, setOnlyMine\] = useState/);
  });

  it('uses the shared filter, view and empty-state logic', () => {
    for (const needle of [
      'toggleStageFilter',
      'COPY.schedule.allStages',
      'scheduleEmptyReason',
      'defaultScheduleView',
      '<ScheduleDayChips',
      '<ScheduleResultsRow',
    ]) {
      expect(index).toContain(needle);
    }
  });

  it('says the lineup is not out, instead of "try another day", when the festival has no sets', () => {
    const cardsEmpty = index.slice(index.indexOf('const cardsEmpty ='), index.indexOf('if (!currentFestival || pickingFestival)'));
    expect(cardsEmpty).toContain('allSets.length === 0 ? COPY.grid.lineupNotOutTitle : COPY.grid.noSetsTitle');
    expect(cardsEmpty).toContain('allSets.length === 0 ? COPY.grid.lineupNotOutBody : COPY.grid.noSetsBody');
    // A load in flight, a failed load and a festival with no days keep their own state.
    expect(cardsEmpty.indexOf('allSets.length === 0 ?')).toBeGreaterThan(cardsEmpty.indexOf('noDaysState'));
  });

  it('finds clashes over the whole day, so a filter that hides one set keeps the badge on the other', () => {
    expect(index).toMatch(/detectConflicts\(getCurrentDaySets\(\), getMyPick\), \[getCurrentDaySets, getMyPick\]/);
  });

  it('lists other-day search matches under a drawn Timeline too; without one the empty state lists them', () => {
    expect(read('components/schedule/ScheduleTimelineView.tsx')).toMatch(
      /\{tbaSection\}\s*\{hasTimeline \|\| !emptyScheduleState \? <View[^>]*>\{otherDayMatches\}<\/View> : null\}/,
    );
  });

  it('shows untimed search matches in an open TBA list, with no empty state above them', () => {
    expect(index).toMatch(
      /const untimedSearch = searchQuery\.trim\(\) !== '' && timedSets\.length === 0 && timelessSets\.length > 0;/,
    );
    expect(index).toMatch(/const emptyScheduleState =\s*untimedSearch \? null : emptyReason === 'search' \? \(\s*searchEmptyState/);
    // The key holds no query text, so typing on does not remount the list.
    expect(index).toContain("key={untimedSearch ? 'search' : 'day'}");
  });

  it('still blames the filters, with their button, when they hide every match', () => {
    const stages = [{ id: 'main', name: 'Main' }] as Stage[];
    const daySets = [{ id: 's1', artist: 'Tipper', stageId: 'main', startTime: null, endTime: null }] as unknown as FestivalSet[];
    // The filter leaves no set, so untimedSearch is false and the search empty state stays.
    expect(splitDaySets([], stages).timelessSets).toHaveLength(0);
    const hidden = searchHiddenByFilters(daySets, 'tipper', stages);
    expect(hidden).toBe(true);
    expect(searchEmptyCopy('tipper', 'Friday', false, hidden).actionLabel).toBe('Clear filters');
    expect(index).toMatch(/searchHidden\s*\? \{ label: searchCopy\.actionLabel, onPress: \(\) => clearScheduleFilters\(\{ keepSearch: true \}\) \}/);
  });

  it('drops the old hide-model stage toggle and per-load default ref', () => {
    expect(index).not.toContain('effectiveStages');
    expect(index).not.toContain('defaultedFestivalRef');
  });

  it('no longer hides the phase band inside the Filters panel', () => {
    expect(index).not.toContain('phase && filtersOpen');
    expect(index).not.toContain('filtersOpen || phase');
  });

  it('applies a deep-link view only after this festival restored its prefs', () => {
    expect(index).toContain('prefsFestivalId !== currentFestival.id');
  });

  it('lets the phase band be dismissed', () => {
    expect(read('components/PhaseHomeActions.tsx')).toContain('Hide these shortcuts');
  });
});
