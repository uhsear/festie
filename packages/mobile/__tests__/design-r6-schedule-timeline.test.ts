// Source-level guards for design sweep r6, schedule grid and timeline.
import { read } from './read-source';

describe('design r6 schedule and grid (source-level guards)', () => {
  it('R6-1: the grid shows a loading state, then "lineup is not out", before "No sets scheduled"', () => {
    const src = read('app/grid.tsx');
    expect(src).toContain('festivalsLoading && allSets.length === 0');
    expect(src).toContain('allSets.length === 0');
    expect(src).toContain('COPY.grid.lineupNotOutTitle');
  });

  it('R6-2: schedule controls take their strings from COPY', () => {
    const controls = read('components/schedule/ScheduleControls.tsx');
    expect(controls).toContain('COPY.grid.refreshSchedule');
    const switcher = read('components/schedule/ScheduleViewSwitcher.tsx');
    expect(switcher).toContain('COPY.schedule.searchPlaceholder');
    expect(controls + switcher).not.toContain('"Search artists or stages"');
    expect(read('components/schedule/ScheduleViewSwitcher.tsx')).toContain('COPY.schedule.searchHide');
    expect(read('components/ScheduleResultsRow.tsx')).toContain('COPY.schedule.clearAll');
    expect(read('app/(tabs)/index.tsx')).not.toContain("'this day'");
  });

  it('Timeline refresh sits in the status row at every width, so the header keeps its room for the festival title', () => {
    const controls = read('components/schedule/ScheduleControls.tsx');
    expect(controls).toContain('{timeline ? (');
    expect(controls).not.toContain('width < 400');
    expect(read('components/schedule/ScheduleHeaderActions.tsx')).not.toContain('refreshSchedule');
  });

  it('R6-4/5: the grid hints at off-screen stages and filters them in place', () => {
    const src = read('app/grid.tsx');
    expect(src).toContain('<EndFade visible=');
    expect(src).toContain('<StageChips');
    expect(read('components/schedule/StageChips.tsx')).toContain('toggleStageFilter(activeStages');
  });

  it('R6-6: a cell names the crew members and their picks', () => {
    expect(read('app/grid.tsx')).toContain('crew.shown.map((o) =>');
  });

  it('R6-7: a failed image export says so before the text share opens', () => {
    const src = read('app/grid.tsx');
    expect(src.match(/COPY\.grid\.imageFailedFallback/g)).toHaveLength(2);
  });

  it('R6-8: TBA headings and the crew row are announced', () => {
    const src = read('components/TBASection.tsx');
    expect(src).toContain('COPY.tba.crewAlsoPicked(others.length)');
    expect(src.match(/accessibilityRole="header"/g)).toHaveLength(2);
  });

  it('R6-10: the active stage dot keeps an aqua ring when it is live', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).not.toContain('active && live &&');
    expect(src).toMatch(/dotActive: \{[^}]*borderWidth: 2/);
  });
});
