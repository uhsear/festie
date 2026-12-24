import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { typeRoles } from '@festie/shared/tokens';
import { compareMinCellW, fitCompareColumns, isWideCompare, nextRowHeights } from '../lib/compareColumns';
import { read } from './read-source';


describe('crew compare source guards', () => {
  // On iOS a screen that makes itself a modal after it mounts is remounted, which resets the option: an endless loop.
  it('no route file sets its own presentation; only a _layout file may', () => {
    const routes = readdirSync(join(__dirname, '../app'), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('_layout.tsx'));
    expect(routes).toContain('crew-compare.tsx');
    expect(routes.filter((f) => /\bpresentation:/.test(read(`app/${f}`)))).toEqual([]);
  });
  it('grid rows grow with the font scale instead of a fixed height', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('compareRowHeight(useWindowDimensions().fontScale)');
    expect(src).not.toMatch(/height: ROW_H,/);
  });
  it('the pinned cell sets the row height and the grid half follows the measured value', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('{ width: rowHeaderW, minHeight: rowHeight },');
    expect(src).not.toMatch(/\bheight: rowHeight\b/);
    expect(src).toContain('onLayout={(e) => measureRow(set.id, e.nativeEvent.layout.height)}');
    expect(src).toContain('styles.gridRowHeight, { height: heights[set.id] ?? rowHeight }]');
    expect(src).toContain('styles.addCell, { width: cellW, height: heights[set.id] ?? rowHeight }]');
  });
  const line = (role: 'label' | 'caption') => Math.round(typeRoles[role].size * typeRoles[role].lineHeight);
  const constant = (name: string) => Number(read('app/crew-compare.tsx').match(new RegExp(`const ${name} = (\\d+);`))?.[1]);
  it.each([1, 1.4])('a row fits one name line plus the time, picked and stage lines at font scale %f', (scale) => {
    expect(read('app/crew-compare.tsx')).toContain('return Math.ceil(ROW_H * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE));');
    // three 2 dp gaps, 6 dp above and below, the 1 dp hairline
    expect(Math.ceil(constant('ROW_H') * scale)).toBeGreaterThanOrEqual((line('label') + 3 * line('caption')) * scale + 6 + 12 + 1);
  });
  it.each([1, 1.4])('a wide row fits two name lines plus the time and picked lines at font scale %f', (scale) => {
    // two 2 dp gaps, 2 dp above and below, the 1 dp hairline
    expect(Math.ceil(constant('WIDE_ROW_H') * scale)).toBeGreaterThanOrEqual(2 * (line('label') + line('caption')) * scale + 4 + 4 + 1);
  });
  it.each([
    // the By time rows: the same lines without the picked line and its gap
    ['narrow row', 'ROW_H', 1, line('label') + 2 * line('caption'), 4 + 12 + 1, 77],
    ['narrow row', 'ROW_H', 1.4, line('label') + 2 * line('caption'), 4 + 12 + 1, 108],
    ['wide row', 'WIDE_ROW_H', 1, 2 * line('label') + line('caption'), 2 + 4 + 1, 68],
    ['wide row', 'WIDE_ROW_H', 1.4, 2 * line('label') + line('caption'), 2 + 4 + 1, 93],
  ])('By time, the %s (%s) at font scale %f fits its lines and leaves no empty band', (_row, name, scale, lines, space, max) => {
    const height = Math.ceil(constant(name) * scale) - Math.floor(constant('COUNT_LINE_H') * scale);
    expect(height).toBeGreaterThanOrEqual(lines * scale + space);
    expect(height).toBeLessThanOrEqual(max);
  });
  it('shows the picked count only in the Most picked order, and always speaks it', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain("const showCount = sort === 'mix';");
    expect(src).toContain('- (showCount ? 0 : Math.floor(COUNT_LINE_H * textScale))');
    expect(src).toMatch(/\{showCount \? \(\s*<Text[^>]*>\s*\{pickedBy\} of \{columns\.length\} picked/);
    expect(src).toContain('${pickedBy} of ${columns.length} picked. ${memberPickSummary(columns, picks)}');
  });
  it.each([
    ['narrow row', 'ROW_H', 1, 95],
    ['narrow row', 'ROW_H', 1.4, 133],
    ['wide row', 'WIDE_ROW_H', 1.4, 118],
  ])('keeps the %s (%s) short at font scale %f: at most %i dp', (_row, name, scale, max) => {
    expect(Math.ceil(constant(name) * scale)).toBeLessThanOrEqual(max);
  });
  it.each([
    // width, font scale, member columns -> wide set column
    [673, 1.4, 4, false],
    [673, 1, 6, false],
    [800, 1.4, 2, true],
    [599, 1, 2, false],
    [600, 1, 2, true],
  ])('at %i dp, font scale %f, %i columns the wide set column is %s', (width, scale, count, wide) => {
    expect(isWideCompare(width, width - 32, count, Math.round(76 * scale), Math.round(240 * scale))).toBe(wide);
  });
  it('the screen takes the wide set column from that rule', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('const twoPane = width >= TWO_PANE_W;');
    expect(src).toContain('isWideCompare(width, width - 2 * t.spacing[4], columns.length, minCellW, wideHeaderW)');
  });
  it('every pull-to-refresh spinner has a themed background', () => {
    const files = ['crew-compare', 'admin/analytics', 'admin/audit', 'admin/crews', 'admin/index',
      'admin/organization-detail', 'admin/organizations', 'admin/reports', 'admin/users'];
    for (const f of files) {
      const src = read(`app/${f}.tsx`);
      expect((src.match(/<RefreshControl/g) ?? []).length).toBe((src.match(/progressBackgroundColor=/g) ?? []).length);
    }
  });
  it('crew-compare reads the shared crew hooks and the profile refresh', () => {
    const src = read('app/crew-compare.tsx');
    for (const needle of [
      'useCrewCompare(',
      'useFestivalCrew(',
      'Most picked',
      'Add ${artist} as',
      'CrewCompareSummary',
    ]) {
      expect(src).toContain(needle);
    }
  });
  it('the shared hook owns the profile refresh the screen waits on', () => {
    expect(read('app/crew-compare.tsx')).toContain('useCrewCompare(sort, ready)');
    expect(read('../shared/src/hooks/useCrewCompare.ts')).toContain('loadProfiles(');
  });
  it('crew-compare shows a loading state before the solo copy', () => {
    const src = read('app/crew-compare.tsx');
    expect(src.indexOf('if (loading)')).toBeGreaterThan(-1);
    expect(src.indexOf('if (loading)')).toBeLessThan(src.indexOf('if (alone)'));
  });
  it('the alone state keeps the day chips and offers the shared invite or open-festival action', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('compareAloneCopy(');
    expect(src.slice(src.indexOf('if (alone)'))).toContain('{dayChips}');
  });
  it('a column header speaks its name once: the avatar above the name is decorative', () => {
    const src = read('app/crew-compare.tsx');
    expect(src.match(/<Avatar\b[^>]*>/g)).toEqual(['<Avatar name={col.name} size="xs" decorative />']);
  });
  it('the day chips carry no heading, because each one names its day', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('const dayChips = <ScheduleDayChips hPad={t.spacing[4]} />;');
    expect(src).not.toContain('>Day</Text>');
  });
  it('only your own pick cell is an accessible unit; the row label names every pick', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('const spoken = !!p && col.isMe;');
    expect(src).toMatch(/style=\{\[styles\.cell, \{ width: cellW \}\]\}[\s\S]{0,200}accessible=\{spoken\}/);
    expect(src).toContain('accessibilityElementsHidden={!spoken}');
    expect(src).toMatch(/accessibilityLabel=\{`[^`]*\$\{memberPickSummary\(columns, picks\)\}`\}/);
  });
  // iOS 26 pops a screen on a right swipe anywhere, which competes with the sideways scroll.
  it('a right swipe on the grid scrolls it; the edge swipe stays', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toMatch(/<Stack\.Screen options=\{\{[^}]*fullScreenGestureEnabled: false[^}]*\}\}/);
    expect(src).not.toContain('gestureEnabled: false');
  });
  it('the crew full notice shows in the members invite bar and the join consent line hides when full', () => {
    expect(read('components/crew/CrewMembersTab.tsx')).toContain('crewCopy.inviteCrewFull(isOwner)');
    expect(read('app/join/[code].tsx')).toMatch(/\{!full && !checking \? \(\s*<Text[^>]*>\s*Crew members can see your picks/);
  });
  it('crew screens never switch the festival to fit a crew', () => {
    expect(read('app/crew-compare.tsx')).not.toContain('useCrewFestival');
    expect(read('app/crew-plan.tsx')).not.toContain('useCrewFestival');
  });
  it('crew-compare no longer refreshes through loadOverlap', () => {
    expect(read('app/crew-compare.tsx')).not.toContain('loadOverlap(');
  });
  it('CrewCompareSummary has the free-together strip and no colour key', () => {
    const src = read('components/CrewCompareSummary.tsx');
    expect(src).toContain('Everyone free');
    expect(src).not.toContain('Crew colour key');
  });
  it('CrewCompareSummary shows the together list as rows that open the set, and no split list', () => {
    const src = read('components/CrewCompareSummary.tsx');
    expect(src).toContain('Sets together');
    expect(src).toContain('router.push(`/set/${item.set.id}`)');
    expect(src).toMatch(/togetherRow: \{[^}]*minHeight: 44/);
    expect(src).not.toMatch(/split/i);
    expect(read('app/crew-compare.tsx')).toContain('together={together}');
  });
  it('the two lists sit behind one closed row that names only what is inside', () => {
    const src = read('components/CrewCompareSummary.tsx');
    expect(src).toContain('Free times and sets together');
    expect(src).toContain('accessibilityLabel={heading}');
    expect(src).toContain('const [open, setOpen] = useState(false);\n  const router');
    expect(src).toContain("name={open ? 'chevron-up' : 'chevron-down'}");
    expect(src).toMatch(/\{open \? \(\s*<View style=\{styles\.body\}>/);
  });
  it('an archived festival offers no Add and no meeting point', () => {
    const screen = read('app/crew-compare.tsx');
    expect(screen).toContain('!p && col.isMe && !readOnly');
    expect(screen.indexOf('useFestivalReadOnly()')).toBeGreaterThan(-1);
    expect(screen.indexOf('useFestivalReadOnly()')).toBeLessThan(screen.indexOf('if (!user)'));
    expect(read('components/CrewCompareSummary.tsx')).toMatch(/\{readOnly \? null : \(\s*<Button\s+label="Add meeting point"/);
  });
  it('CrewSuggestionStrip takes a title', () => {
    expect(read('components/CrewSuggestionStrip.tsx')).toContain('title');
  });
});

describe('crew compare measured rows', () => {
  const none: Record<string, number> = {};
  it('ignores a row at the minimum or less than 1 dp over it', () => {
    expect(nextRowHeights(none, 'a', 93, 93)).toBe(none);
    expect(nextRowHeights(none, 'a', 93.9, 93)).toBe(none);
  });
  it('stores a taller row unrounded, and only once', () => {
    const stored = nextRowHeights(none, 'a', 110.4, 93);
    expect(stored).toEqual({ a: 110.4 });
    expect(nextRowHeights(stored, 'a', 110.4, 93)).toBe(stored);
    expect(nextRowHeights(none, 'a', 94, 93)).toEqual({ a: 94 });
  });
  it('drops the entry of a row that returns to the minimum and keeps the others', () => {
    expect(nextRowHeights({ a: 110, b: 120 }, 'a', 93, 93)).toEqual({ b: 120 });
  });
});

describe('crew compare design sweep round 2', () => {
  const src = read('app/crew-compare.tsx');
  it('the summary and chips scroll with the grid', () => {
    const scroll = src.slice(src.indexOf('<ScrollView\n          style={styles.flex1}'));
    expect(scroll.slice(0, 700)).toContain('{renderListHeader(false)}');
  });
  it('puts the sort control in the corner cell, names both orders and caps every grid text at the font scale', () => {
    const corner = src.slice(src.indexOf('styles.cornerCell'), src.indexOf('styles.headerClip'));
    expect(corner).toContain("sort === 'time' ? 'By time' : 'Most picked'");
    expect(corner).toContain("setSort(sort === 'time' ? 'mix' : 'time')");
    expect(corner).toContain("`Sort sets, ${sort === 'time' ? 'by time' : 'most picked'}`");
    expect(corner).toContain('accessibilityHint="Switches the order."');
    expect(src).not.toMatch(/<Text style=\{styles\.(colHeaderText|cornerText|dash)\}>/);
  });
  it('announces Add with its priority and keeps empty cells out of the swipe order', () => {
    // The toast names the clash and offers Undo (crewPickAdd.test.ts); a failed add drops the focus handoff.
    expect(src).toContain("showToast(message, { kind: 'success', onUndo })");
    expect(src).toMatch(/void addPick\(set, priority, \{\s*onFailed: \(\) => \{\s*pendingFocus\.current = null;/);
    expect(src).toContain('Add ${artist} as ${PRIORITY_SYMBOLS[topPriority].label}');
    expect(src).toContain('accessible={spoken}');
  });
  it('pins the day chips with the column header and describes the whole row to screen readers', () => {
    expect(src).toContain('<View style={styles.stickyBlock}>');
    expect(src).toContain("[name, timeRange, stageName].filter(Boolean).join(', ')");
    expect(src).toContain("'TBA'");
    expect(src).toContain('<ScheduleDayChips hPad={t.spacing[4]} />');
  });
});

describe('crew compare design round 3', () => {
  it('pins the column header row and drives it from the grid scroll', () => {
    const src = read('app/crew-compare.tsx');
    expect(src).toContain('stickyHeaderIndices={[1]}');
    expect(src).toContain('Animated.multiply(scrollX, -1)');
  });
  it('draws Must as an outline, not a coral fill', () => {
    expect(read('app/crew-compare.tsx')).toMatch(/p === 'must'\s+\? 'transparent'/);
  });
  it('does not repeat each picker in the row label', () => {
    expect(read('app/crew-compare.tsx')).not.toContain('pickedNames');
  });
  it('names the row button with time and stage', () => {
    expect(read('app/crew-compare.tsx')).toContain('[name, timeRange, stageName].filter(Boolean)');
  });
});

describe('crew compare design sweep round 4', () => {
  const src = read('app/crew-compare.tsx');
  it('shows the crew line, with no member colours and no sideways hint', () => {
    // No member count: the columns hold only the selected day's members.
    expect(src).toContain('{`${activeCrew.name} · ${festivalName}`}');
    expect(src).not.toContain('cellDot');
    expect(src).not.toContain('colBar');
    expect(src).not.toContain('Swipe the grid');
  });
  it('wraps friend-picks banner buttons and uses the corrected stage colour for the badge border', () => {
    const fp = read('app/friend-picks.tsx');
    expect(fp).toContain("flexWrap: 'wrap'");
    expect(fp).toContain('{ borderColor: stageTextColor }');
  });
});

describe('crew compare design sweep round 5', () => {
  const src = read('app/crew-compare.tsx');
  it('moves the header with a native-driven scroll value, not a JS scrollTo', () => {
    expect(src).toContain('useNativeDriver: true');
    expect(src).toContain('<Animated.ScrollView');
    expect(src).not.toContain('headerScrollRef');
  });
  it('each row label summarises every member pick', () => {
    expect(src).toContain('memberPickSummary(columns, picks)');
    expect(src).toContain("'no pick'");
  });
  it('hands screen-reader focus to the new pick cell after Add', () => {
    expect(src).toContain('AccessibilityInfo.setAccessibilityFocus');
    expect(src).toContain('findNodeHandle(node)');
    expect(src).toContain('pendingFocus.current = cellKey');
  });
  it('scales the cell width with the font scale and keeps pill text on one line', () => {
    expect(src).toContain('CELL_W * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE)');
    expect(src).toMatch(/styles\.pillText[\s\S]{0,120}numberOfLines=\{1\}/);
  });
  it('scrolls by whole columns and marks hidden ones in the header only', () => {
    expect(src).toContain('snapToInterval={cellW}');
    const header = src.slice(src.indexOf('styles.headerClip'), src.indexOf('styles.gridWrap'));
    expect(header.match(/<EndFade/g)).toHaveLength(2);
    expect(src.match(/<EndFade/g)).toHaveLength(2);
  });
  it('keeps half of the left fade over the empty end of the corner cell, so the first name stays readable', () => {
    const clip = src.slice(src.indexOf('<View style={styles.headerClip}>'), src.indexOf('styles.gridWrap'));
    expect(clip.slice(0, clip.indexOf('\n              </View>'))).not.toContain('<EndFade');
    expect(clip).toContain('left: t.spacing[4] + rowHeaderW - t.spacing[8] / 2');
    expect(clip).toContain('<EndFade side="left" visible chevron bottom={t.spacing[2]} />');
  });
  it.each([
    // width, font scale, columns -> cell width, whole columns
    [360, 1, 6, 100, 2],
    [393, 1, 6, 233 / 3, 3],
    [430, 1.118, 6, 85, 3],
    [430, 1, 2, 135, 2],
    [320, 1.4, 6, 109, 1],
  ])('fits whole columns at %i pt, font scale %f, %i columns', (width, scale, count, cellW, visible) => {
    const available = width - 32 - Math.round(128 * scale);
    const fit = fitCompareColumns(available, Math.round(76 * scale), count);
    expect(fit.visible).toBe(visible);
    expect(fit.cellW).toBeCloseTo(cellW);
    expect(fit.cellW * fit.visible).toBeCloseTo(available);
  });
  it('fits two people on a 411 dp screen at 1.4 text, without changing the cell at normal text', () => {
    expect(compareMinCellW(76)).toBe(76);
    const available = 411 - 32 - Math.round(128 * 1.4);
    expect(fitCompareColumns(available, compareMinCellW(76 * 1.4), 5).visible).toBe(2);
    expect(read('app/crew-compare.tsx')).toContain(
      'compareMinCellW(CELL_W * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE))',
    );
  });
  it('caps the summary lists behind an expandable disclosure', () => {
    const summary = read('components/CrewCompareSummary.tsx');
    expect(summary).toContain('const LIMIT = 3');
    expect(summary).toContain('accessibilityState={{ expanded: open }}');
  });
});
