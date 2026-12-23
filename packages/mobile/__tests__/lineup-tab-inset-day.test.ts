import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from './read-source';

import { useTabBarInset } from '../hooks/useListBottomInset';

const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('react-native-safe-area-context', () => ({
  // What an iPhone reports inside a tab: the 49 pt bar plus the 34 pt home indicator.
  useSafeAreaInsets: () => ({ top: 59, bottom: 83, left: 0, right: 0 }),
}));

describe('tab body inset', () => {
  beforeEach(() => {
    platform.OS = 'ios';
  });

  it('counts the iOS tab bar once, and adds nothing on Android', () => {
    expect(useTabBarInset()).toBe(83);
    platform.OS = 'android';
    expect(useTabBarInset()).toBe(0);
  });

  it('sizes both Lineup views with the shared hook', () => {
    const lineup = read('app/(tabs)/index.tsx');
    expect(lineup).toContain('const scheduleViewportBottomInset = useTabBarInset();');
    expect(lineup.match(/marginBottom: scheduleViewportBottomInset/g)).toHaveLength(2);
    expect(lineup).not.toContain('IOS_NATIVE_TAB_BAR_HEIGHT');
  });
});

describe('the day tabs stay in view while the lineup scrolls', () => {
  const lineup = read('app/(tabs)/index.tsx');

  it('pins them between the view switcher and both scrolling bodies, in search too', () => {
    // One copy, and no condition around it.
    expect(lineup.match(/<ScheduleDayChips\b/g)).toHaveLength(1);
    expect(lineup).toMatch(/<ScheduleViewSwitcher\s[^>]*\/>\s*(?:\{\/\*[^]*?\*\/\}\s*)?<ScheduleDayChips hPad=\{hPad\} \/>/);
    expect(lineup.indexOf('<ScheduleDayChips')).toBeLessThan(lineup.indexOf("{viewMode === 'cards' ? (\n        <ScheduleCardsView"));
    expect(read('components/schedule/ScheduleControls.tsx')).not.toContain('ScheduleDayChips');
  });

  it('opens a newly chosen day at the top of Cards, and of a Timeline with nothing drawn', () => {
    expect(lineup).toMatch(
      /useEffect\(\(\) => \{\s*hideScrollTop\(\);\s*listRef\.current\?\.scrollToOffset\(\{ offset: 0, animated: false \}\);\s*\}, \[selectedDay, hideScrollTop\]\);/,
    );
    expect(lineup).toMatch(
      /if \(!hasTimeline\) timelineScrollRef\.current\?\.scrollTo\(\{ y: 0, animated: false \}\);\s*\}, \[selectedDay, hasTimeline\]\);/,
    );
  });

  it('moves a drawn Timeline to the same hour of the new day, and again once its rows are laid out', () => {
    const timeline = read('components/TimelineView.tsx');
    const hook = timeline.slice(timeline.indexOf('export function useTimelineScroll('), timeline.indexOf('function blockTop('));
    expect(hook).toContain('if (!drawn || !last || last.dayDate === dayDate) return;');
    expect(hook).toContain('if (dayChangeRef.current) showSameHour(y, last, drawn);');
    expect(hook).toMatch(/if \(change && timeBounds\) showSameHour\(change\.y, change\.from, \{[^}]*gridOffset: controlsH \+ height \}\);/);
    expect(hook).toContain('offsetAtSameHour(y, from, to, ROW_HEIGHT / SLOT_MINUTES)');
    // A day with nothing drawn has no hour to keep.
    expect(read('components/schedule/ScheduleTimelineView.tsx')).toContain('timeBounds: hasTimeline ? timeBounds : null,');
  });

  it('does not repeat the day in the Cards group headers', () => {
    const rows = lineup.slice(lineup.indexOf('const nextRows ='), lineup.indexOf('const rows ='));
    expect(rows).toContain('label: g.label');
    expect(rows).toContain("key: 'group-lineup-tba', label: stages.length === 0 ? COPY.tba.time : COPY.tba.group");
    expect(lineup).not.toContain('dayPrefix');
  });
});

describe('Lineup settle-up shortcut', () => {
  it('reads a balance only for the crew of a festival that is not archived', () => {
    expect(read('app/(tabs)/index.tsx')).toMatch(/const myBalance =\s+festivalCrew && !readOnly \? /);
  });
});
