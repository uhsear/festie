// Source-level guards for the schedule-grid deferral fixes (mobile vitest has no RN renderer).
import { read } from './read-source';

describe('schedule-grid deferrals', () => {
  it('the grid and the picks empty state pass festivalsLoaded, so an empty catalogue resolves to "none"', () => {
    expect(read('app/grid.tsx')).toContain('error: festivalsError, festivalsLoaded })');
    expect(read('components/picks/PicksNoFestivalState.tsx')).toContain('error, festivalsLoaded })');
  });

  it('a festival with no stages drops the stage line and the "Stage and time TBA" group name', () => {
    const index = read('app/(tabs)/index.tsx');
    expect(index).toMatch(/unscheduled\s+stageName=""/);
    expect(index).toMatch(
      /datedCards\.length > 0 && \(festivalHasTimedSets \|\| filteredSets\.length > 0\)\s*\? \[\{ kind: 'groupHeader' as const, key: 'group-lineup-tba'/,
    );
    expect(index).toContain("label: stages.length === 0 ? COPY.tba.time : COPY.tba.group");
    expect(read('components/SetCardMobile.tsx')).toContain('{stageName ? (');
  });

  it('the schedule header and the late badge read their text from COPY', () => {
    expect(read('app/(tabs)/index.tsx')).toContain('COPY.scheduleLabels.switchFestivalA11y(');
    expect(read('components/SetCardMobile.tsx')).toContain('COPY.scheduleLabels.lateNight');
  });
});
