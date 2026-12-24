import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const src = readFileSync(join(__dirname, 'grid.tsx'), 'utf8');

describe('mobile Grid screen', () => {
  it('snaps, zooms, fits two stages, picks on hold, offers pick actions to screen readers, marks clashes and shows TBA', () => {
    for (const needle of [
      'snapToInterval={colW}',
      'GRID_ZOOM_LEVELS',
      'twoUpColumnWidth(',
      'holdToPick(',
      'accessibilityActions=',
      'ClashHatch',
      'ClashChip',
      'allTba',
    ]) {
      expect(src).toContain(needle);
    }
  });
  it('snaps sideways only, so a flick through the day glides', () => {
    expect(src).not.toContain('snapToOffsets');
    expect(src.match(/decelerationRate="fast"/g)).toHaveLength(1);
  });
  it('moves the stage names and hours with the grid on the native thread, never by scrollTo from a scroll handler', () => {
    expect(src.match(/onScroll=\{.*/g)).toEqual(['onScroll={scroll.onBodyScroll}', 'onScroll={onColsScroll}']);
    const track = src.slice(src.indexOf('const trackCols ='), src.indexOf('const onColsScroll ='));
    const events = src.match(/Animated\.event\([\s\S]*?\n +\}\),\n/g)!;
    expect(events).toHaveLength(2);
    for (const event of events) expect(event).toContain('useNativeDriver: true');
    for (const handler of [track, ...events]) expect(handler).not.toContain('scrollTo');
    expect(src).toContain('transform: [{ translateX: scroll.left }]');
    expect(src).toContain('transform: [{ translateY: scroll.up }]');
    for (const strip of ['headerStrip', 'gutterStrip']) {
      expect(src).toMatch(new RegExp(` {2}${strip}: \\{[^}]*overflow: 'hidden'`));
    }
  });
  it('starts the labels at the top left again after a day or search with nothing to draw', () => {
    expect(src).toContain('if (!gridShown && firstCol !== 0) setFirstCol(0);');
    expect(src).toMatch(/if \(gridShown\) return;\s*scroll\.x\.setValue\(0\);\s*scroll\.y\.setValue\(0\);/);
  });
  it('moves the grid and its labels back together when a zoom, day or stage change ends the grid before the scroll position', () => {
    expect(src).toContain('onContentSizeChange={keepBodyInRange}');
    expect(src).toContain('onContentSizeChange={keepColsInRange}');
    const body = src.slice(src.indexOf('const keepBodyInRange ='), src.indexOf('const keepColsInRange ='));
    expect(body).toContain('const max = Math.max(0, h - bodyH);');
    expect(body).toContain('if (scroll.getBodyY() <= max) return;');
    expect(body).toMatch(/scroll\.y\.setValue\(max\);\s*bodyScrollRef\.current\?\.scrollTo\(\{ y: max, animated: false \}\);/);
    const cols = src.slice(src.indexOf('const keepColsInRange ='), src.indexOf('const gridShown ='));
    expect(cols).toContain('const max = Math.max(0, w - (windowW - gutterW));');
    expect(cols).toContain('if (firstCol * colW <= max) return;');
    expect(cols).toMatch(
      /trackCols\(max\);\s*scroll\.x\.setValue\(max\);\s*colsScrollRef\.current\?\.scrollTo\(\{ x: max, animated: false \}\);/,
    );
  });
  it('records each vertical jump before it scrolls, so a shorter day or zoom never clamps from the old offset', () => {
    // The clamp, the re-centre on NOW and the zoom step.
    expect(src.match(/bodyScrollRef\.current\?\.scrollTo\(\{[^}]*animated: false \}\)/g)).toHaveLength(3);
    expect(
      src.match(/scroll\.setBodyY\((\w+)\);[^}]*?bodyScrollRef\.current\?\.scrollTo\(\{ (?:y: )?\1, animated: false \}\)/g),
    ).toHaveLength(3);
  });
  it('hides the columns, not the scroller that hears the touch, until the first jump to NOW', () => {
    const tags = src.match(/<Animated\.ScrollView\s[\s\S]*?\n {8,10}>\n/g)!;
    expect(tags).toHaveLength(2);
    const [body, cols] = tags;
    expect(body).toContain('onTouchStart={onBodyTouch}');
    // iOS gives no touch to a view with opacity 0, so only the scroller inside it fades.
    expect(body).toContain('style={styles.body}');
    expect(body).not.toContain('bodyOpacity');
    expect(cols).toContain('style={{ opacity: bodyOpacity }}');
    expect(src).toContain('style={[styles.gutterStrip, { width: gutterW, opacity: bodyOpacity }]}');
  });
  it('shows the columns after the jump, a touch or the time limit, and never jumps after a touch', () => {
    expect(src).toContain("useFirstShow(bodyHidden, useCallback(() => setReveal('late'), [setReveal]))");
    const touch = src.slice(src.indexOf('const onBodyTouch ='), src.indexOf('// A new day starts uncentred'));
    expect(touch).toMatch(/if \(!bodyHidden\) return;\s*didAutoScroll\.current = true;\s*setReveal\('touched'\);/);
    expect(src).toContain('if (didAutoScroll.current || nowPx == null || bodyH === 0) return;');
    expect(src).toMatch(/scrollTo\(\{ y: target, animated: false \}\);[^;]*requestAnimationFrame\(\(\) => setReveal\('placed'\)\);/);
  });
  it('offers "Jump to now" only while the NOW line is off the screen, on every vertical scroll', () => {
    expect(src).toContain('setNowInView(nowLineInView(nowPx, scroll.getBodyY(), bodyH))');
    expect(src).toContain('scroll.watchBodyY(check)');
    expect(src).toMatch(/bodyY = next;\s*heard\(\);/);
    expect(src).toMatch(/bodyY = e\.nativeEvent\.contentOffset\.y;\s*heard\(\);/);
    expect(src).toContain('<NowButtonFade shown={!nowInView}>');
  });
  it('memoises the stage columns, so a swipe mounts one column and does not redraw the rest', () => {
    expect(src).toContain('const GridColumn = memo(function GridColumn(');
    expect(src).toContain('stageSets: setsByStage.get(st.id) ?? NO_SETS,');
  });
  it('goes back only from the left edge, so a swipe to earlier stages stays on the screen', () => {
    expect(src).toContain('fullScreenGestureEnabled: false');
  });
  it('gives the set cell a pressed state and keeps hold-to-pick on it', () => {
    expect(src).toMatch(/<AppPressable\s+key=\{set\.id\}[\s\S]*?\{\.\.\.holdToPick\(set\.id, pick\)\}/);
    expect(src).not.toMatch(/<Pressable\b/);
  });
  it('counts and clears the genre filter in the results row', () => {
    expect(src).toContain('onClearAll={() => clearScheduleFilters()}');
    expect(src).toContain('activeGenreCount: activeGenres.length');
  });
  it('counts the TBA matches in the results row, so a TBA-only day never reads "0 sets"', () => {
    expect(src).toContain('count: timedSets.length + untimedSets.length,');
    expect(src).toContain('tbaCount: untimedSets.length,');
  });
  it('keeps the stage chips above the column heads, so each head sits on its column', () => {
    const chips = src.indexOf('<StageChips');
    expect(chips).toBeGreaterThan(src.lastIndexOf('<ScheduleDayChips'));
    expect(chips).toBeLessThan(src.indexOf('style={[styles.headerBar'));
    expect(src).toMatch(/<\/View>\s*<View style=\{styles\.bodyRow\}>/);
  });
  it('shows one crew count badge on tiles tall enough for it, and names the crew in the tile label', () => {
    for (const needle of ['getCrewScopedOtherPicks', 'buildGridCrewAvatarsBySet(', 'crew && height >= MIN_CELL_H', 'name="people"', '{crew.total}', 'crew.label', 'crew.shown.map((o) =>', 'hasActiveCrew', 'getOtherPicks }']) {
      expect(src).toContain(needle);
    }
    expect(src).not.toContain('<Avatar');
    expect(src).not.toContain('getOverlapCount');
  });
  it('names the stage filter button like the Lineup filter, so the chips take a row only while open or filtering', () => {
    expect(src).toContain('const stageChipsShown = stagesOpen || stageFilterActive;');
    expect(src).toContain('accessibilityState={{ expanded: stageChipsShown }}');
    expect(src).toMatch(/\{stageChipsShown \? \(\s*<View style=\{styles\.optionsRow\}>/);
    // The bare word opens it; a count is spoken only while a filter narrows the columns.
    expect(src).toMatch(
      /const stageFilterLabel = stageFilterActive\s*\? COPY\.scheduleLabels\.stagesShown\(visibleStages\.length, stages\.length\)\s*: COPY\.grid\.stagesLabel;/,
    );
    const button = src.slice(src.indexOf('<View style={styles.daysRow}>'), src.indexOf('<View style={styles.optionsRow}>'));
    expect(button).toContain('<ScheduleDayChips');
    // With one stage there is no filter, and the button names the zoom instead.
    expect(button).toContain(
      'accessibilityLabel={stages.length > 1 ? COPY.scheduleLabels.filterByStageA11y(stageFilterLabel) : zoomLabel(zoom)}',
    );
    expect(button).toContain('stageChipsShown && scheduleStyles.toggleButtonActive');
    expect(button).toContain('name="options-outline"');
    expect(button).toContain('color={stageChipsShown ? t.colors.accent.aqua');
    expect(src).toMatch(/ {2}stageToggle: \{\s*width: 44,\s*height: 44,/);
    expect(src).not.toMatch(/chevron-(up|down)/);
  });
  it('holds the stage chips and both zoom buttons in the one options row, and the zoom without a stage filter', () => {
    const row = src.slice(src.indexOf('<View style={styles.optionsRow}>'), src.indexOf('<View style={styles.statusRow}>'));
    expect(row).toMatch(/\{stages\.length > 1 \? \(\s*<FadeScrollRow[^]*<StageChips[^]*<\/FadeScrollRow>\s*\) : null\}/);
    const zooms = row.slice(row.indexOf(') : null}'));
    expect(zooms).toContain('onPress={() => changeZoom(zoom - 1)}');
    expect(zooms).toContain('onPress={() => changeZoom(zoom + 1)}');
    expect(src).toContain('accessibilityHint={stageChipsShown ? undefined : COPY.grid.zoomButtonsHint}');
    expect(src).not.toContain('styles.toolbar');
  });
  it('gives the clash and freshness chips a row with no height of its own', () => {
    const row = src.slice(src.indexOf('<View style={styles.statusRow}>'), src.indexOf('{resultsRow}\n      {/* The how-to'));
    expect(row).toContain('<ClashChip count={clashCount} picked={stageChipsShown ? picked : 0} />');
    expect(row).toContain('<FreshnessChip surface="schedule" />');
    const style = / {2}statusRow: \{([^}]*)\}/.exec(src)![1]!;
    expect(style).not.toMatch(/height|paddingVertical|paddingTop|paddingBottom/i);
  });
  it('offers the grid image and the lock screen image from the one header share button', () => {
    expect(src).toContain('onPress={openShareMenu}');
    expect(src).toContain('ActionSheetIOS.showActionSheetWithOptions(');
    expect(src).toContain('Alert.alert(');
    expect(src.match(/COPY\.grid\.shareImageA11y/g)!.length).toBeGreaterThan(1);
    expect(src).not.toContain('phone-portrait-outline');
  });
  it('teaches and offers no picking on an ended festival, and still opens the set', () => {
    expect(src).toContain('const readOnly = useFestivalReadOnly();');
    expect(src).toContain('{picked === 0 && canPick && !readOnly ? (');
    expect(src).toContain('{...(readOnly ? NO_HOLD : null)}');
    expect(src).toContain('accessibilityActions={readOnly ? undefined :');
    expect(src).toContain('onPress={() => router.push(`/set/${set.id}`)}');
    // Both TBA lists, under the grid and on a day with no times.
    expect(src.match(/canPick=\{canPick && !readOnly\}/g)).toHaveLength(2);
  });
  it('gives every state of the screen the id the smoke flows wait for', () => {
    expect(src.match(/<View style=\{styles\.screen\} testID="grid-screen">/g)).toHaveLength(src.match(/styles\.screen\}/g)!.length);
  });
  it('drops the fixed column width and scale', () => {
    expect(src).not.toContain('const COL_W = 132');
    expect(src).not.toContain('const PX_PER_MIN = 1.6');
  });
});
