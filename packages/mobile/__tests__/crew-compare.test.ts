import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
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
  it('pick cells are accessible units', () => {
    expect(read('app/crew-compare.tsx')).toMatch(/style=\{\[styles\.cell, \{ width: cellW \}\]\}[\s\S]{0,160}accessible=\{!!p\}/);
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
  it('CrewCompareSummary shows the split and together lists', () => {
    const src = read('components/CrewCompareSummary.tsx');
    expect(src).toContain('Crew splits up');
    expect(src).toContain('Sets together');
    expect(read('app/crew-compare.tsx')).toContain('split={split}');
  });
  it('the three lists sit behind one closed row', () => {
    const src = read('components/CrewCompareSummary.tsx');
    expect(src).toContain('Free times and splits');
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
    expect(src).toContain("Added ${artist} as ${priority ? PRIORITY_SYMBOLS[priority].label : 'a pick'}");
    expect(src).toContain('Add ${artist} as ${PRIORITY_SYMBOLS[topPriority].label}');
    expect(src).toContain('accessible={!!p}');
  });
  it('pins the day chips with the column header and describes the whole row to screen readers', () => {
    expect(src).toContain('<View style={styles.stickyBlock}>');
    expect(src).toContain("[name, timeRange, stageName].filter(Boolean).join(', ')");
    expect(src).toContain("'TBA'");
    expect(src).toContain('<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.daysContent}>');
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
    expect(src).toContain("pluralize(columns.length, 'member')");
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
  it('caps the summary lists behind an expandable disclosure', () => {
    const summary = read('components/CrewCompareSummary.tsx');
    expect(summary).toContain('const LIMIT = 3');
    expect(summary).toContain('accessibilityState={{ expanded: open }}');
  });
});
