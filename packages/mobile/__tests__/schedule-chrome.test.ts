// Source-level guards for the Lineup chrome cut (DP-34). Mobile vitest runs in plain node.
import { read } from './read-source';

describe('Lineup view switcher', () => {
  const src = read('components/schedule/ScheduleViewSwitcher.tsx');

  it('offers Cards, Timeline and Grid only when the festival has timed sets', () => {
    expect(src).toMatch(/\{timesNotOut \? null : \(\s*<View [^>]*>\s*<SegmentedControl\s+options=\{VIEW_OPTIONS\}/);
    expect(src).toContain('= SCHEDULE_VIEWS.map((v) => ({');
    expect(src).not.toContain('full-grid-action');
  });

  it('pushes the Grid route without storing it as the view', () => {
    expect(src).toContain("onChange={(view) => (view === 'grid' ? router.push('/grid') : setScheduleView(view))}");
  });

  const searchBar = src.slice(src.indexOf('  if (searchOpen) {\n    return ('), src.indexOf('  <View style={[styles.viewSwitcher'));

  it('draws one search row in place of the heading, segments and icons while search is open', () => {
    expect(searchBar).toMatch(/^ {2}if \(searchOpen\) \{\s*return \(\s*<View style=\{\[styles\.searchBar/);
    expect(searchBar).not.toContain('<SegmentedControl');
    expect(searchBar).not.toContain('options-outline');
    expect(read('components/schedule/ScheduleControls.tsx')).not.toContain('<TextInput');
  });

  it('keeps the one search field mounted while the text changes, so it keeps focus and the keyboard', () => {
    expect(src.match(/<TextInput\b/g)).toHaveLength(1);
    // Only the clear button depends on the text.
    expect(searchBar.match(/ \? \(/g)).toHaveLength(1);
    expect(searchBar.indexOf('{searchQuery.length > 0 ? (')).toBeGreaterThan(searchBar.indexOf('<TextInput'));
    // A restored query opens the row with showSearch off, so an edit must hold the row open.
    expect(src).toMatch(/const editQuery = \(query: string\) => \{\s*setShowSearch\(true\);\s*setSearchQuery\(query\);/);
    expect(searchBar).toContain('onChangeText={editQuery}');
    expect(searchBar).toContain("onPress={() => editQuery('')}");
    expect(searchBar).toContain('autoFocus={showSearch && searchQuery.length === 0}');
    expect(searchBar).toContain('Raw TextInput on purpose');
  });

  it('has one way to close search, Cancel, and no X on the search icon', () => {
    expect(searchBar).toMatch(/onPress=\{toggleSearch\}[^>]*accessibilityLabel=\{COPY\.schedule\.searchHide\}\s*>\s*<Text[^>]*>\s*Cancel\s*<\/Text>/);
    expect(src).not.toContain("'close'");
    expect(src).toMatch(/if \(searchOpen\) \{[^}]*setSearchQuery\(''\);\s*setShowSearch\(false\);/);
  });

  it('sets the search text level with the magnifier, in a 44 pt row', () => {
    const styles = read('components/schedule/styles.ts');
    expect(styles).toMatch(/searchInput: \{[^}]*typeStyle\('body'\),[^}]*lineHeight: undefined,/);
    expect(styles).toMatch(/searchRow: \{[^}]*minHeight: 44,/);
    expect(styles).toMatch(/searchCancel: \{[^}]*minHeight: 44,/);
  });
});

describe('Lineup scroll-to-top button', () => {
  it('is a quiet round arrow at the minimum touch target, with a spoken name and no word', () => {
    const button = read('components/ScrollTopButton.tsx');
    expect(button).toContain('accessibilityLabel={label}');
    expect(button).toContain('name="arrow-up"');
    expect(button).not.toContain('<Text');
    const styles = read('components/schedule/styles.ts');
    expect(styles).toContain("const SCROLL_TOP_SIZE = Platform.OS === 'ios' ? 44 : 48;");
    const block = styles.slice(styles.indexOf('scrollTopButton: {'), styles.indexOf('zoneLabel: {'));
    expect(block).toContain('backgroundColor: t.colors.bg.elevated');
    expect(block).not.toContain('accent.aqua');
  });

  it('hides when the app scrolls the list up itself, and when the Cards list goes away', () => {
    const cards = read('components/schedule/ScheduleCardsView.tsx');
    expect(cards).toContain('label="Scroll to top of the lineup"');
    expect(cards).toContain('useEffect(() => hideScrollTop, [hideScrollTop]);');
    const index = read('app/(tabs)/index.tsx');
    expect(index).toMatch(/const revealControls = \(\) => \{\s*hideScrollTop\(\);/);
    expect(index).toMatch(/const scrollCardsToTop = useCallback\(\(\) => \{\s*haptics\.select\(\);\s*hideScrollTop\(\);/);
  });
});

describe('Lineup controls', () => {
  const controls = read('components/schedule/ScheduleControls.tsx');

  it('puts Group by in the filters panel, on Cards only', () => {
    expect(controls).toContain("const showGroupBy = viewMode === 'cards' && filteredSets.length > 0;");
    expect(controls).toMatch(/\{showGroupBy \? \(\s*<View style=\{\[styles\.groupByRow/);
    expect(controls).toContain('|| showGroupBy) ? (');
    expect(read('components/schedule/ScheduleCardsView.tsx')).not.toContain('Group by');
  });

  it('folds the phase shortcuts into the status line row', () => {
    const row = controls.slice(controls.indexOf('const statusItems'), controls.indexOf('  return (\n<>'));
    expect(row).toContain('<ScheduleStatusLine');
    expect(row).toContain('<PhaseHomeActions compact');
    expect(controls).not.toMatch(/<View style=\{\{ paddingHorizontal: hPad \}\}>\s*<PhaseHomeActions/);
  });

  it('keeps the status chips on one scrolling line in both views, with the fade so nothing looks cut', () => {
    expect(controls).toMatch(/<FadeScrollRow\s[^>]*styles\.statusScrollContent[^>]*>\s*\{statusItems\}\s*<\/FadeScrollRow>/);
    expect(controls).not.toMatch(/viewMode === 'timeline' \? \(\s*<FadeScrollRow/);
    // Bare chips: nothing wraps them, so the row is the only layout.
    expect(read('components/PhaseHomeActions.tsx')).toContain('if (compact) return content;');
    expect(read('components/ScheduleStatusLine.tsx')).not.toContain('<View');
    const styles = read('components/schedule/styles.ts');
    expect(styles).toMatch(/statusLine: \{\s*marginVertical: -6,/);
    expect(styles).toMatch(/statusScrollContent: \{[^}]*paddingVertical: 6,/);
    // Under the pinned day tabs and over the stage strip, the Timeline's chips need their own gap.
    expect(styles).toMatch(/statusLineTimeline: \{\s*marginVertical: -2,/);
  });

  it('keeps the offline chip in the status row, mounted in both views for its reminder, until the festival ends', () => {
    const row = controls.slice(controls.indexOf('const statusItems'), controls.indexOf('  return (\n<>'));
    expect(row).toContain("{user && phase !== 'post' ? <OfflineStatusChip remind hidden={cardOffersDownload} /> : null}");
    expect(controls).toContain('{statusItems}');
    // Hidden, never unmounted, and only while the ready card on screen can start the download: a done row cannot.
    // While that card is closed the chip still reports a download that runs or failed.
    expect(controls.replace(/\s+/g, ' ')).toContain(
      "const cardOffersDownload = showReadyCard && ready.items.some((item) => item.key === 'offline' && !item.done) && (readyOpen || 'idle');",
    );
    expect(read('components/FestivalReadyCard.tsx')).toContain("if (item.key === 'offline' && !item.done && user && festivalId) {");
  });

  it('offers Clear all only when more than the search text narrows the list', () => {
    expect(controls).toContain(
      'const queryIsOnlyFilter = !stageFilterActive && !genreFilterActive && !mineActive && !viewAs.target;',
    );
    expect(controls).toContain('onClearAll={queryIsOnlyFilter ? undefined : clearAllFilters}');
    expect(read('components/ScheduleResultsRow.tsx')).toMatch(/\{onClearAll \? \(\s*<AppPressable/);
  });

  it('shows only the results while searching, hiding the status row without unmounting it', () => {
    expect(controls).toContain('{filtersOpen && !searchOpen && (');
    expect(controls).toMatch(
      /<View\s+style=\{searchOpen \|\| panelOpen \? styles\.statusHidden : \[styles\.statusLine, timeline && styles\.statusLineTimeline\]\}\s*>\s*<FadeScrollRow/,
    );
    expect(controls).toContain('{!searchOpen && days.length > 1 && zoneLabel ? (');
    expect(read('components/schedule/ScheduleCardsView.tsx')).toContain(
      "{searchQuery.trim() === '' ? <SetTimesBanner hPad={hPad} /> : null}",
    );
  });

  it('draws the Festival ready card only while search and the filters are closed, without letting the shortcuts pop in', () => {
    expect(controls).toContain('const showReadyCard = ready.visible && !searchOpen && !filtersOpen;');
    expect(controls).toMatch(/\{showReadyCard \? \(\s*<View [^>]*>\s*<FestivalReadyCard/);
    expect(controls).toContain('const showPhaseActions = !ready.visible && homeActions.length > 0');
  });

  it('hides the status line for the panel the person opened, not for an active filter, which would hide the offline state', () => {
    expect(read('app/(tabs)/index.tsx')).toContain('panelOpen={showFilters}');
  });

  it('draws Group by as tinted chips, so the view switcher keeps the only solid aqua fill', () => {
    expect(controls).not.toContain('<SegmentedControl');
    const chips = controls.slice(controls.indexOf('{SCHEDULE_GROUP_BYS.map('), controls.indexOf('{showDaysGoing ? ('));
    expect(chips).toContain('on && styles.filterChipActiveTinted');
    expect(chips).toContain('haptics.select();');
    expect(chips).toContain('setScheduleGroupBy(g.key);');
    expect(chips).toContain('accessibilityState={{ selected: on }}');
  });

  it('offers My picks only with picks, and the days row last, from three days up, not after the festival and not while no act has a day', () => {
    expect(controls).toContain('const showMyPicks = !!currentProfile && canFilterMine;');
    expect(controls).toContain("const showDaysGoing = days.length > 2 && phase !== 'post' && !noDays;");
    expect(controls.indexOf('{showDaysGoing ? (')).toBeGreaterThan(controls.indexOf('{showGroupBy ? ('));
  });

  it('keeps the offline chip as short as the phase chips, with a 44 pt touch target', () => {
    const chip = read('components/OfflineStatusChip.tsx');
    expect(chip).toMatch(/chipButton: \{\s*minHeight: 32,/);
    expect(chip).toContain('hitSlop={CHIP_HIT_SLOP}');
  });

  it('shows the Now strip on Cards only, since the Timeline has its own up-next line and the header Now pill', () => {
    expect(controls).toMatch(/viewMode === 'cards' \? \(\s*<View style=\{searchOpen \? styles\.statusHidden : \{ paddingHorizontal: hPad \}\}>\s*<NowNextStrip/);
  });

  it('keeps a gap under the Now strip, since the status row below adds none', () => {
    expect(read('components/NowNextStrip.tsx')).toMatch(/strip: \{[^}]*marginBottom: t\.spacing\[2\],/);
  });

  it('puts the clash chip and the up-next line in the status line and hides the how-to line once a set is picked', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).toMatch(/\{picked === 0 \? \(\s*<View style=\{styles\.hintRow\}>/);
    // Bare items: the chip and the countdown add no row of their own.
    expect(src).toMatch(/<>\s*<ClashChip compact count=\{count\} picked=\{picked\} \/>\s*\{nextPickLabel \? \(/);
    expect(src).toMatch(/<Text style=\{styles\.countdownText\} numberOfLines=\{1\}/);
    expect(src).toContain('accessibilityLabel={COPY.scheduleLabels.upNextA11y(nextPickLabel.eta, nextPickLabel.name)}');
    expect(src.match(/<ClashChip\b/g)).toHaveLength(1);
    // After the offline state, before the shortcuts.
    expect(controls).toMatch(/<ScheduleStatusLine [^>]*\/>\s*\{timelineStatus\}\s*\{showPhaseActions/);
    // Only over a drawn Timeline: "No clashes" above an empty day would mislead.
    expect(read('app/(tabs)/index.tsx')).toMatch(
      /timelineStatus=\{\s*viewMode === 'timeline' && hasTimeline \? \(\s*<TimelineStatus /,
    );
  });

  it('rounds the up-next minutes down, as "in N min" on Now & Next does', () => {
    expect(read('components/TimelineView.tsx')).toContain(
      'const eta = formatSpan(Math.max(1, Math.floor((nextPick.startMs - nowMs) / 60_000)), { short: true });',
    );
  });

  it('keeps the slim clash chip at a 44 pt touch target, and the Grid on the full one', () => {
    const chip = read('components/ClashChip.tsx');
    expect(chip).toMatch(/compact: \{\s*minHeight: 32,/);
    expect(chip).toContain('const COMPACT_HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };');
    expect(chip).toContain('hitSlop={compact ? COMPACT_HIT_SLOP : undefined}');
    expect(read('app/grid.tsx')).not.toMatch(/<ClashChip[^>]*compact/);
  });

  it('gives the view switcher and the search row the same height rules, with no vertical padding', () => {
    const styles = read('components/schedule/styles.ts');
    for (const name of ['viewSwitcher', 'searchBar']) {
      const block = new RegExp(`\\n  ${name}: \\{([^}]*)\\}`).exec(styles)![1]!;
      expect(block, name).not.toMatch(/padding(Vertical|Top|Bottom)/);
    }
  });
});
