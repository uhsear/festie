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
  it('shows crew-scoped avatars, falls back to the count on narrow tiles, and labels the tile', () => {
    for (const needle of ['getCrewScopedOtherPicks', 'buildGridCrewAvatarsBySet(', 'AVATAR_MIN_COL_W', 'size="xxs"', 'crew.label', 'hasActiveCrew', 'getOtherPicks }']) {
      expect(src).toContain(needle);
    }
    expect(src).not.toContain('getOverlapCount');
  });
  it('drops the fixed column width and scale', () => {
    expect(src).not.toContain('const COL_W = 132');
    expect(src).not.toContain('const PX_PER_MIN = 1.6');
  });
});
