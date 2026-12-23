import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const src = readFileSync(join(__dirname, 'grid.tsx'), 'utf8');

describe('mobile Grid screen', () => {
  it('snaps, zooms, fits two stages, picks on hold, offers pick actions to screen readers, marks clashes and shows TBA', () => {
    for (const needle of [
      'snapToOffsets',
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
    expect(src).toContain('{stages.length > 1 && stageChipsShown ? (');
    // The bare word opens it; a count shows only while a filter narrows the columns.
    expect(src).toMatch(
      /const stageFilterLabel = stageFilterActive\s*\? COPY\.scheduleLabels\.stagesShown\(visibleStages\.length, stages\.length\)\s*: COPY\.grid\.stagesLabel;/,
    );
    expect(src).toContain('accessibilityLabel={COPY.scheduleLabels.filterByStageA11y(stageFilterLabel)}');
    const button = src.slice(src.indexOf('styles.stageToggle,'), src.indexOf('<ClashChip count={clashCount}'));
    expect(button).toContain('stageChipsShown && scheduleStyles.toggleButtonActive');
    expect(button).toContain('name="options-outline"');
    expect(button).toContain('{stageFilterLabel}');
    expect(src).not.toMatch(/chevron-(up|down)/);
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
