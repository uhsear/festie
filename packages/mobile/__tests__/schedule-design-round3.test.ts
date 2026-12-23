// Source-level guards for design sweep round 3 (schedule timeline and grid). Mobile vitest runs in
// plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';

describe('design sweep round 3: schedule timeline and grid', () => {
  it('keeps the Now button clear of the tab bar and of the stage dots', () => {
    expect(read('components/TimelineView.tsx')).toContain('bottom: t.spacing[5] + bottomInset');
    // The dots sit in the sticky strip at the top of the page; the button floats at its bottom.
    const page = read('components/schedule/ScheduleTimelineView.tsx');
    expect(page.indexOf('<TimelineStageStrip')).toBeLessThan(page.indexOf('</ScrollView>'));
    expect(page.indexOf('<TimelineNowButton')).toBeGreaterThan(page.indexOf('</ScrollView>'));
  });

  it('colours the stage name through the contrast helper', () => {
    expect(read('components/TimelineView.tsx')).toContain('ensureStageTextContrast(stageColor, t.colors.bg.sticky)');
  });

  it('gives timeline blocks the pick accessibility actions the grid has', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).toContain('accessibilityActions={readOnly ? undefined : pickMenuItems(');
    expect(src).toContain('onAccessibilityAction');
  });

  it('hides the axis labels from screen readers on both surfaces', () => {
    const timeline = read('components/TimelineView.tsx');
    const grid = read('app/grid.tsx');
    expect(timeline).toContain('importantForAccessibility="no-hide-descendants"');
    expect(grid).toContain('importantForAccessibility="no-hide-descendants"\n          style={[styles.gutterStrip');
  });

  it('caps the scale of the Now button and the page label', () => {
    const timeline = read('components/TimelineView.tsx');
    expect(timeline).toContain('<Text style={styles.pageLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
    expect(timeline).toContain('<Text style={styles.fabText} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
    expect(read('app/grid.tsx')).toContain('<Text style={styles.fabText} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
  });

  it('clips a padded tile at the next set on its stage instead of overlapping it', () => {
    expect(read('components/TimelineView.tsx')).toContain('const nextStart = sets.reduce');
    expect(read('app/grid.tsx')).toContain('const nextStart = stageSets.reduce');
  });

  it('widens timeline columns on tablets', () => {
    expect(read('components/TimelineView.tsx')).toContain('width >= 900 ? 3 : 2');
  });

  it('guards unreadable times and a festival without stages on the grid and the tab', () => {
    const grid = read('app/grid.tsx');
    expect(grid).toContain('gridTimesOff(bounds.span / 15)');
    expect(grid).toContain('COPY.grid.noStagesTitle');
    expect(grid).toContain('COPY.grid.openCards');
    const tab = read('app/(tabs)/index.tsx');
    expect(tab).toContain('gridTimesOff(timeBounds.totalSlots)');
    expect(tab).toContain('!timesOff');
  });

  it('blames the filter, not missing times, when the day has timed sets', () => {
    const tab = read('app/(tabs)/index.tsx');
    expect(tab).toContain('const dayTimesPending =');
    expect(tab).not.toContain("timelessSets.length > 0 ? 'Set times not announced yet'");
  });

  it('routes the schedule copy through COPY', () => {
    expect(read('components/schedule/ScheduleHeaderActions.tsx')).toContain('accessibilityLabel={COPY.nowNext.open}');
    const grid = read('app/grid.tsx');
    expect(grid).toContain('message={COPY.grid.chooseFestival}');
    expect(grid).not.toContain('No timed sets to display');
    const tab = read('app/(tabs)/index.tsx');
    expect(tab).toContain('COPY.grid.stageUnknown');
    expect(tab).not.toContain("|| 'Unknown'");
  });

  it('shows a column-shaped skeleton for the timeline cold load', () => {
    expect(read('components/schedule/ScheduleTimelineView.tsx')).toContain('<ScheduleSkeleton hPad={hPad} timeline />');
    expect(read('components/schedule/ScheduleSkeleton.tsx')).toContain('timeline = false');
  });
});
