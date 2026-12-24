// Source-level guards for the T17 mobile Grid changes. Mobile vitest runs in
// plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';


describe('T17 mobile Grid (source-level guards)', () => {
  it('grid screen uses shared filtering and is titled by the festival', () => {
    const src = read('app/grid.tsx');
    expect(src).toContain('getFilteredSets');
    expect(src).toContain('const screenTitle = currentFestival?.name ?? COPY.grid.title;');
    expect(src).toContain('testID="grid-screen"');
    expect(src).not.toContain("'Schedule grid'");
    expect(src).toContain('<ScheduleDayChips');
  });

  it('grid search empty state uses the shared copy and blames hidden-by-filter matches', () => {
    const src = read('app/grid.tsx');
    expect(src).toContain('searchEmptyCopy(');
    expect(src).toContain('searchHiddenByFilters(');
  });

  it('day chips honour hidden days and use typeStyle', () => {
    const src = read('components/ScheduleDayChips.tsx');
    expect(src).toContain('visibleDayIndexes');
    expect(src).toContain('typeStyle');
  });

  it('grid and timeline set blocks lay the pick and clash badge beside the title, not over it', () => {
    for (const file of ['app/grid.tsx', 'components/TimelineView.tsx']) {
      const src = read(file);
      const iconRow = src.slice(src.indexOf('  iconRow: {'), src.indexOf('  },', src.indexOf('  iconRow: {')));
      expect(iconRow).not.toContain("position: 'absolute'");
      expect(src).toMatch(/titleRow: \{\s*flexDirection: 'row'/);
    }
  });

  it('grid and timeline blocks inset the title from the clash hatch', () => {
    const grid = read('app/grid.tsx');
    expect(grid).toMatch(/cellClashed: \{\s*paddingLeft: t\.spacing\[3\]/);
    expect(grid.match(/styles\.cell, cellStyle, hatchInset/g)).toHaveLength(2);
    const timeline = read('components/TimelineView.tsx');
    expect(timeline).toMatch(/setBlockClashed: \{\s*paddingLeft: t\.spacing\[3\]/);
    expect(timeline).toContain('mark ? styles.setBlockClashed : null');
  });

  it('day chips are compact two-line pills that share one width, so three fit a 320 dp row', () => {
    const src = read('components/ScheduleDayChips.tsx');
    const chip = src.slice(src.indexOf('  dayChip: {'), src.indexOf('  dayChipContent: {'));
    expect(chip).toContain('paddingHorizontal: t.spacing[3]');
    expect(chip).toContain('minHeight: 44');
    expect(chip).not.toContain("flexDirection: 'row'");
    expect(src).toContain('{chip.short}');
    expect(src).toContain('width: dayChipWidth(contentMax, share, t.spacing[3])');
    expect(src).toContain('style={[styles.dayChip, chipWidth]}');
    // The "+N hidden" chip keeps its own width, outside the equal share.
    expect(src.match(/style=\{\[styles\.dayChip, chipWidth\]\}/g)).toHaveLength(1);
    expect(src).toContain('onLayout={(e) => setHiddenW(e.nativeEvent.layout.width)}');
  });

  it('day chips and the filter rows show a fade and chevron on each side with hidden chips', () => {
    const chips = read('components/ScheduleDayChips.tsx');
    expect(chips).toContain('<EndFade side="left" visible={less} chevron />');
    expect(chips).toContain('<EndFade visible={more} chevron />');
    const controls = read('components/schedule/ScheduleControls.tsx');
    // Filter rows, "Days I'm going" and the Timeline status row; none relies on Android's fadingEdgeLength.
    expect(controls.match(/<FadeScrollRow\s/g)).toHaveLength(3);
    expect(controls).not.toContain('fadingEdgeLength');
    const fade = read('components/EndFade.tsx');
    expect(fade).toContain('setLess(view > 0 && x > 1);');
    expect(fade).toContain('importantForAccessibility="no-hide-descendants"');
  });

  it('stage chips paint their pill on a background sibling, so Android cannot clip the label', () => {
    const chips = read('components/schedule/StageChips.tsx');
    expect(chips.match(/<View style=\{\[styles\.stageChipBg, /g)).toHaveLength(2);
    expect(chips.match(/style=\{styles\.stageChip\}/g)).toHaveLength(2);
    const styles = read('components/schedule/styles.ts');
    const chip = styles.slice(styles.indexOf('stageChip: {'), styles.indexOf('stageChipBg: {'));
    expect(chip).not.toContain('borderRadius');
    expect(chip).not.toContain('backgroundColor');
  });

  it('the schedule tab and the grid share one set of stage chips, with All stages and a selection haptic', () => {
    for (const file of ['components/schedule/ScheduleControls.tsx', 'app/grid.tsx']) {
      expect(read(file)).toContain('<StageChips');
      expect(read(file)).not.toContain('toggleStageFilter');
    }
    const chips = read('components/schedule/StageChips.tsx');
    expect(chips).toContain('accessibilityState={{ selected: activeStages.length === 0 }}');
    expect(chips.match(/haptics\.select\(\);/g)).toHaveLength(2);
  });

  it('grid time gutter widens at large text so "12PM" keeps clear of the screen edge', () => {
    const src = read('app/grid.tsx');
    expect(src).toContain('const GUTTER_W_LARGE = 56');
    expect(src).toContain('const gutterW = useLargeText() ? GUTTER_W_LARGE : GUTTER_W');
    expect(src).toContain('twoUpColumnWidth(windowW, gutterW)');
    expect(src).toContain('<View style={[styles.corner, { width: gutterW }]} />');
  });

  it('grid cell title takes as many lines as the cell height allows instead of a fixed two', () => {
    const src = read('app/grid.tsx');
    expect(src).toContain('numberOfLines={cellTitleLines(height, textScale, showTime)}');
    expect(src).toContain('const { compact, showTime } = cellLayout(height, textScale);');
    expect(src).toMatch(/\{showTime \? \(\s*<Text style=\{styles\.cellTime\}/);
    // The poster and the screen draw the same tile.
    expect(src.match(/hatchInset, compactPad\]/g)).toHaveLength(2);
    expect(src).toMatch(/ {2}cellCompact: \{\s*paddingVertical: 2,\s*gap: 0,/);
    expect(src).toContain('const textScale = Math.min(fontScale, MAX_FONT_SCALE)');
  });

  it('the NOW line sits behind opaque set tiles on the grid and the timeline, with its label in the gutter', () => {
    const grid = read('app/grid.tsx');
    const nowLine = grid.slice(grid.indexOf('  nowLine: {'), grid.indexOf('  nowLabel: {'));
    expect(nowLine).not.toContain('zIndex');
    expect(grid).toContain('backgroundColor: t.colors.bg.primary,');
    expect(grid).toContain('styles.cellTint');
    expect(grid).toContain('style={[styles.nowLabel, { top: nowPx - nowLabelH / 2 }]}');
    const tl = read('components/TimelineView.tsx');
    const block = tl.slice(tl.indexOf('  setBlock: {'), tl.indexOf('  setBlockTint: {'));
    expect(block).toContain('zIndex: 1');
    const line = tl.slice(tl.indexOf('  nowLine: {'), tl.indexOf('  nowDot: {'));
    expect(line).toContain('zIndex: 0');
    expect(tl).toContain('styles.setBlockTint');
  });

  it('results row keeps its Clear all filters label', () => {
    expect(read('components/ScheduleResultsRow.tsx')).toContain('COPY.schedule.clearAllFilters');
  });
});
