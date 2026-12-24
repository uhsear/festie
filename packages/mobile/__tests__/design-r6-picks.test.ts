import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('design sweep r6: mobile picks (source-level guards)', () => {
  it('omits the stage when it is unknown instead of drawing "Stage" (R6-30)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).not.toContain("|| 'Stage'");
  });

  it('Back tests the derived plan list, not stale state (R6-32)', () => {
    const src = read('app/(tabs)/picks.tsx');
    const block = src.slice(src.indexOf("addEventListener('hardwareBackPress'"));
    expect(block).toContain('if (activePlanList)');
    expect(src.indexOf('const activePlanList')).toBeLessThan(src.indexOf("addEventListener('hardwareBackPress'"));
  });

  it('shows controls only with picks and puts offline card, bulk panel, Listen below the rows (R6-33)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toMatch(/const controlsRow =\s+stats\.total > 0/);
    expect(src).toContain('ListFooterComponent={picksFooter}');
    const header = read('components/picks/PicksHeader.tsx');
    expect(header).not.toContain('OfflineReadinessCard');
    expect(header).not.toContain('bulkPanel');
    expect(header).not.toContain('listenSection');
  });

  it('puts crew suggestions in the footer, and marked acts up top only with no picks', () => {
    const src = read('app/(tabs)/picks.tsx');
    const footer = src.slice(src.indexOf('const picksFooter'), src.indexOf('const refreshControl'));
    expect(footer).toContain('<CrewSuggestionStrip />');
    expect(footer).toContain('{noPicks ? null : <MarkedNoSet />}');
    const header = read('components/picks/PicksHeader.tsx');
    expect(header).not.toContain('CrewSuggestionStrip');
    expect(header).toContain('{noPicks ? <MarkedNoSet /> : null}');
  });

  it('meet-up location and walk text can wrap (R6-34)', () => {
    const src = read('components/PlanRows.tsx');
    const walk = src.slice(src.indexOf('export function WalkRow'), src.indexOf('export function GapRow'));
    expect(walk).not.toContain('numberOfLines={1}');
    const meet = src.slice(src.indexOf('export function MeetRow'), src.indexOf('export function PlanListRow'));
    expect(meet).toContain('numberOfLines={3}');
  });

  it('reports a Spotify link that will not open (R6-39)', () => {
    expect(read('components/picks/PicksListenSection.tsx')).toContain('Couldn’t open Spotify.');
  });

  it('one search placeholder, named by view (R6-41)', () => {
    const src = read('components/picks/PicksSearchField.tsx');
    expect(src).toContain('placeholder="Search artist or stage"');
    expect(src).toContain("'Search reminders'");
    expect(src).toContain("'Search notes'");
  });

  it('chips say they filter and Share has a name and guest hint (R6-42)', () => {
    expect(read('components/picks/StatChip.tsx')).toContain('`Filter: ${label}, ${count} ${unit}`');
    const menu = read('components/picks/PicksShareMenu.tsx');
    expect(menu).toContain('accessibilityLabel={COPY.picks.share}');
    expect(menu).toContain("'Sign in to share a link or QR'");
  });

  it('a read-only clash link selects Clashes, clears the search and returns to the top', () => {
    const src = read('app/(tabs)/picks.tsx');
    const select = src.slice(src.indexOf('const selectClashFilter'), src.indexOf("if (show !== 'clashes'"));
    expect(select).toContain('setPlanList(null);');
    expect(select).toContain("if (effectiveFilter !== 'clashes') toggleFilter('clashes');");
    expect(select).toContain("setSearch('');");
    expect(select).toContain('setSearchOpen(false);');
    const branch = src.slice(src.indexOf('if (readOnly) {'), src.indexOf('offset: clashY'));
    expect(branch).toContain('selectClashFilter()');
    expect(branch).toContain('scrollToOffset({ offset: 0, animated: !reduceMotion })');
  });

  it('a festival that is over shows no clash cards, and its clash link selects Clashes', () => {
    expect(read('components/picks/PicksHeader.tsx')).toContain('{ended ? null : <ClashCards ');
    const src = read('app/(tabs)/picks.tsx');
    const branch = src.slice(src.indexOf('} else if (ended || clashesOver) {'), src.indexOf('offset: clashY'));
    expect(branch).toContain('selectClashFilter()');
  });

  it('shows cards only for clashes still to come, and its clash link filters when none is left', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('usePicksPlan({ nowMs: useNow(60_000) })');
    expect(src).toContain('const clashesOver = conflictGroups.length > 0 && openClashes.length === 0;');
    expect(src).toContain('conflictGroups={openClashes}');
  });

  it('a festival that is over offers no bulk add', () => {
    expect(read('app/(tabs)/picks.tsx')).toContain('const bulkPanel = hasBulkGroups && !ended ? (');
  });

  it('My day leads the chips, toggles back to the grouping, and All leaves it', () => {
    const row = read('components/picks/PicksSummaryRow.tsx');
    expect(row).toContain('const myDayActive = myDayMode && !activePlanList;');
    expect(row).toContain('accessibilityState={{ selected: myDayActive }}');
    expect(row.indexOf('COPY.myDay.name')).toBeLessThan(row.indexOf('label="All"'));
    expect(row).toContain("active={effectiveFilter === 'all' && !activePlanList && !myDayMode}");
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain("setGroupModeHaptic(myDayMode && !activePlanList ? groupMode : 'myday')");
    expect(src).toContain("if (next === 'all') setMyDayMode(false);");
  });

  it('the options fold starts closed and its icon reports expanded and active', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('const [optionsOpen, setOptionsOpen] = useState(false);');
    expect(src).toContain("optionsActive={search.length > 0 || groupMode !== 'day' || order !== 'openers'}");
    const header = read('components/picks/PicksHeader.tsx');
    expect(header).toContain('const optionsTinted = optionsOpen || optionsActive;');
    expect(header).toContain('accessibilityState={{ expanded: optionsOpen }}');
    expect(header).toContain("list options${optionsActive ? ', active' : ''}");
  });

  it('the stacked large-text group control is not a pill', () => {
    expect(read('components/picks/styles.ts')).toMatch(/segmentLarge: \{[^}]*borderRadius: t\.radii\.default/);
  });

  it('closes an empty search with the options fold, and keeps one that has text', () => {
    expect(read('app/(tabs)/picks.tsx')).toContain('if (optionsOpen && !search) setSearchOpen(false)');
  });
});
