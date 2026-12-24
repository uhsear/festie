import { readFileSync } from 'node:fs';
import { read as readSource } from './read-source';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');
const page = () => read('../components/schedule/ScheduleTimelineView.tsx');
const timeline = () => read('../components/TimelineView.tsx');

describe('mobile timeline height (FND-025)', () => {
  it('has exactly one vertical scroller: the page, never a stage column', () => {
    expect(page().match(/<ScrollView\b/g)).toHaveLength(1);
    expect(timeline()).not.toMatch(/<ScrollView\b/);
    expect(timeline()).not.toContain('nestedScrollEnabled');
    // The one list in the timeline pages sideways through the stages.
    expect(timeline().match(/<(?:Animated\.)?FlatList\n/g)).toHaveLength(1);
    expect(timeline()).toMatch(/<(?:Animated\.)?FlatList\n[^>]*\n\s*horizontal\n/);
  });
  it('measures the row that holds the hours and the carousel, since inside it the list always sits at 0', () => {
    expect(timeline()).toMatch(
      /<View\s+style=\{\[styles\.carouselRow, wide && styles\.carouselRowWide\]\}\s+onLayout=\{\(e\) => onRowsHeight\(e\.nativeEvent\.layout\.y\)\}/,
    );
  });
  it('puts no height cap on the carousel, so every column is as tall as its day', () => {
    expect(timeline()).not.toMatch(/minHeight: Math\.round\(windowHeight/);
    expect(timeline()).toContain('<View style={{ height: totalHeight }}>');
    expect(timeline()).not.toContain('carouselList');
    expect(page()).toContain('<Animated.View style={[styles.timelineBody, { opacity: bodyOpacity }]}>');
    expect(page()).not.toMatch(/\{ height: /);
  });
  it('pads the end of the page, so the last set clears the tab bar', () => {
    expect(page()).toContain('contentContainerStyle={[styles.fallbackScroll, { paddingBottom: listBottomPad }]}');
    expect(page()).toContain('marginBottom: scheduleViewportBottomInset');
  });
  it('scrolls freely: no snap points and no fast deceleration on the page', () => {
    expect(page()).not.toMatch(/snapTo|decelerationRate/);
  });
  it('scrolls the timeline controls away with the page', () => {
    const src = readSource('app/(tabs)/index.tsx');
    expect(src).not.toMatch(/maxHeight: Math\.round\(height \* 0\.3\)/);
    expect(src).toMatch(/onLayout=\{\(e\) => setTimelineViewportH\(/);
  });
  it('sticks the stage strip, a direct child of the page, and lets go of it after the timeline', () => {
    // Child 0 is the controls, 1 the strip, 2 the timeline, 3 the empty view that pushes the strip away.
    expect(page()).toContain('stickyHeaderIndices={hasTimeline ? [1, 3] : undefined}');
    expect(page()).toMatch(
      /\{controls\}<\/View>\s*\{hasTimeline \? \(\s*<TimelineStageStrip\b[^]*?\) : null\}\s*\{hasTimeline \? \(\s*<Animated\.View style=\{\[styles\.timelineBody, \{ opacity: bodyOpacity \}\]\}>[^]*?\) : null\}\s*\{hasTimeline \? <View \/> : null\}/,
    );
  });
  it('docks the TBA list below the timeline in the page scroll', () => {
    const src = readSource('app/(tabs)/index.tsx');
    expect(src).not.toMatch(/<ScrollView style=\{\{ flexGrow: 0, maxHeight: Math\.round\(height \* 0\.4\)/);
    const view = page();
    expect(view.lastIndexOf('{tbaSection}')).toBeGreaterThan(view.indexOf('<TimelineView'));
    expect(view.lastIndexOf('{tbaSection}')).toBeLessThan(view.indexOf('{lineup}'));
  });
  it('floats the Now button over the page, outside the tall content', () => {
    expect(page()).toMatch(/<\/ScrollView>\s*\{hasTimeline && nowIndicator !== null \? \(\s*<TimelineNowButton/);
  });
});

describe('mobile timeline auto-scroll', () => {
  it('aims at the page and adds what sits above the carousel', () => {
    expect(timeline()).toContain('controlsH + rowsH');
    expect(read('../hooks/useNowIndicator.ts')).toContain('gridOffset + ');
  });
  it('stops for good after a drag of the page and waits while search is open', () => {
    expect(timeline()).toContain('onScrollBeginDrag');
    expect(timeline()).not.toContain('userScrolledRef.current = false');
    expect(page()).toContain('autoScroll: hasTimeline && !searchOpen,');
  });
  it('stops for good when the person opens the filters, but not for a panel a saved filter holds open', () => {
    // An active filter forces the panel open, so open with no active filter means a tap on the toggle.
    expect(page()).toContain(
      'filtersOpenedByHand: filtersOpen && !mineActive && !stageFilterActive && !genreFilterActive,',
    );
    // Latched before the gate, so the filter the person then picks does not start the jump again.
    expect(timeline()).toMatch(
      /if \(filtersOpenedByHand\) userScrolledRef\.current = true;\s*if \(!autoScroll \|\|[^\n]*userScrolledRef\.current\) return;/,
    );
  });
});

describe('mobile timeline on an archived festival', () => {
  it('offers no hold-to-pick, no pick actions and no hint', () => {
    expect(timeline()).toContain('{...(readOnly ? null : holdToPick(s.id, myPick))}');
    expect(timeline()).toContain('accessibilityActions={readOnly ? undefined : pickMenuItems(');
    expect(timeline()).toMatch(/\{readOnly \? null : \(\s*<>\s*\{picked === 0 \? \(/);
  });
});
