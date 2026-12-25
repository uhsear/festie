import { readFileSync } from 'node:fs';
import { read as readSource } from './read-source';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');
const index = () => readSource('app/(tabs)/index.tsx');

describe('Schedule tab audit fixes', () => {
  it('retries a missing festival once per id, not in an endless loop', () => {
    const src = index();
    expect(src).toMatch(/reloadTriedRef\.current === currentFestivalId\) return;/);
    expect(src).toMatch(/reloadTriedRef\.current = currentFestivalId;/);
  });
  // The store drops a load that began with a sign-in the server refused, so without this the guest's load never ran.
  it('gives a guest the festival tries again once the sign-in has ended, before the tries are read', () => {
    const src = index();
    const reset = src.search(/if \(user\) return;\s*reloadTriedRef\.current = null;\s*revalidatedRef\.current = false;\s*\}, \[user\]\);/);
    expect(reset).toBeGreaterThan(-1);
    expect(reset).toBeLessThan(src.indexOf('reloadTriedRef.current === currentFestivalId) return;'));
  });
  it('keeps one page ScrollView for timeline and fallback so the search input is not remounted', () => {
    const src = index();
    expect(src).toMatch(/const hasTimeline = timeBounds !== null && visibleStages\.length > 0 && !timesOff;/);
    expect(src).not.toMatch(/\) : timeBounds && visibleStages\.length > 0 \? \(/);
    expect(src.match(/ref=\{timelineScrollRef\}/g)).toHaveLength(1);
  });
  it('scrolls the controls into view when Search or Filters opens', () => {
    const src = index();
    expect(src).toMatch(/timelineScrollRef\.current\?\.scrollTo\(\{ y: 0/);
    expect(src).toMatch(/\} else \{\s*revealControls\(\);\s*setShowSearch\(true\);/);
    expect(src).toMatch(/if \(!filtersOpen\) revealControls\(\);/);
  });
  it('never snaps the timeline page, so the end of the day is always reachable', () => {
    expect(index()).not.toMatch(/snapToOffsets|snapToEnd/);
    expect(index()).toContain('paddingBottom: listBottomPad');
  });
  it('scrolls the selected day chip into view', () => {
    const src = read('../components/ScheduleDayChips.tsx');
    expect(src).toMatch(/ref=\{scrollRef\}/);
    expect(src).toMatch(/scrollRef\.current\?\.scrollTo\(\{ x: Math\.max\(0, target\)/);
    // Only when the chip is outside the view, and clear of the edge fade.
    expect(src).toContain('if (chip.x - edge < x) target = chip.x - edge;');
    expect(src).toMatch(/chipX\.current\.set\(day\.index/);
  });
  it('unfolds Earlier today for a search or when nothing is left to come', () => {
    const src = index();
    expect(src).toMatch(/const earlierForced = restSets\.length === 0 \|\| searchQuery\.trim\(\) !== '';/);
    expect(src).toMatch(/const showEarlier = earlierOpen \|\| earlierForced;/);
  });
  it('keeps the Earlier today row after it opens so it can be collapsed again', () => {
    expect(index()).toMatch(/earlierSets\.length > 0 && !earlierForced/);
    expect(index()).not.toMatch(/earlierSets\.length > 0 && !showEarlier/);
  });
  it('keeps the carousel and the strip on the same stage when the day changes', () => {
    const src = index();
    const strip = src.slice(src.indexOf('<TimelineStageStrip'), src.indexOf('/>', src.indexOf('<TimelineStageStrip')));
    const carousel = src.slice(src.indexOf('<TimelineView'), src.indexOf('/>', src.indexOf('<TimelineView')));
    // One page for both, and no key: a remount per day would send both back to the first stage.
    for (const part of [strip, carousel]) {
      expect(part).toContain('activePage={activePage}');
      expect(part).not.toContain('key=');
    }
    // Only a mount sets the first stage; the effect depends on nothing that changes with the day.
    const timeline = read('../components/TimelineView.tsx');
    expect(timeline).toMatch(/useLayoutEffect\(\(\) => \{\s*setActivePage\(0\);\s*\}, \[setActivePage\]\);/);
    expect(timeline.match(/setActivePage\(0\)/g)).toHaveLength(1);
  });
  it('clamps the timeline active page when a stage filter shrinks the carousel', () => {
    expect(read('../components/TimelineView.tsx')).toMatch(
      /if \(activePage >= visibleStages\.length\) setActivePage\(Math\.max\(0, visibleStages\.length - 1\)\)/,
    );
  });
  it('offers genre chips on single-stage festivals', () => {
    const src = index();
    expect(src).not.toMatch(/stages\.length > 1 && genreChips\.length > 0/);
    expect(src).toMatch(/\{genreChips\.length > 0 \? \(/);
  });
});
