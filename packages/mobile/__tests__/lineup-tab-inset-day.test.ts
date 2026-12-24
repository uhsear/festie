import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from './read-source';

import { useTabBarInset } from '../hooks/useListBottomInset';
import { dayChipWidth } from '../lib/dayChipWidth';

const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', () => ({ Platform: platform }));
// What an iPhone reports inside a tab: the 49 pt bar plus the 34 pt home indicator.
const insets = vi.hoisted(() => ({ top: 59, bottom: 83, left: 0, right: 0 }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => insets,
  initialWindowMetrics: { insets: { top: 59, bottom: 34, left: 0, right: 0 } },
}));

describe('tab body inset', () => {
  beforeEach(() => {
    platform.OS = 'ios';
    insets.bottom = 83;
  });

  it('clears the bar on the first frame, when the tab still reports the window inset', () => {
    insets.bottom = 34;
    expect(useTabBarInset()).toBe(83);
    platform.OS = 'android';
    expect(useTabBarInset()).toBe(0);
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

  it('pins them beside or directly below the view switcher, above both scrolling bodies, in search too', () => {
    // One copy, always drawn: in the switcher's row on a wide screen, in the row below it otherwise.
    expect(lineup.match(/<ScheduleDayChips\b/g)).toHaveLength(1);
    expect(lineup).toContain('const dayChips = <ScheduleDayChips hPad={daysInRow ? 0 : hPad} />;');
    expect(lineup).toMatch(
      /<ScheduleViewSwitcher\s[^>]*dayChips=\{daysInRow \? dayChips : null\}\s*\/>\s*\{\/\*[^]*?\*\/\}\s*\{daysInRow \? null : dayChips\}/,
    );
    expect(lineup.indexOf('<ScheduleDayChips')).toBeLessThan(lineup.indexOf("{viewMode === 'cards' ? (\n        <ScheduleCardsView"));
    expect(read('components/schedule/ScheduleControls.tsx')).not.toContain('ScheduleDayChips');
  });

  it('shares the row only on a wide screen, at normal text, with set times out and days to choose', () => {
    expect(lineup).toContain('const daysInRow = wide && !largeText && festivalHasTimedSets && days.length > 1;');
    // The slot follows the view switch, and the search field and Cancel, so opening search never drops the days.
    const switcher = read('components/schedule/ScheduleViewSwitcher.tsx');
    expect(switcher.match(/\{daySlot\}/g)).toHaveLength(2);
    expect(switcher).toMatch(/Cancel\s*<\/Text>\s*<\/AppPressable>\s*\{daySlot\}\s*<\/View>/);
    expect(switcher).toMatch(/<\/View>\s*\)\}\s*\{daySlot\}\s*<AppPressable/);
    expect(switcher).toContain('<View key="days" style={styles.daySlot}>');
  });

  describe('the split of the shared row', () => {
    const styles = read('components/schedule/styles.ts');
    const block = (name: string) => new RegExp(`\\n  ${name}: \\{([^}]*)\\}`).exec(styles)?.[1] ?? '';
    const switchW = Number(/flexBasis: (\d+),/.exec(block('switcherWithDays'))?.[1] ?? 0);
    const split = (windowW: number) => {
      // The 16 dp screen edges, the search and filter buttons, three 4 dp gaps and the day slot's 4 dp margin.
      const free = windowW - 2 * 16 - 2 * 44 - 3 * 4 - 4;
      return { switchW, daysW: free - switchW };
    };

    it('gives the view switch a fixed width, because Yoga shares free space on top of a minWidth', () => {
      expect(block('switcherWithDays')).toMatch(/flexGrow: 0,\s*flexShrink: 0,\s*flexBasis: 232,/);
      expect(block('switcherWithDays')).not.toContain('minWidth');
    });

    it('leaves the view switch the width that keeps its labels whole at text scale 1.2, from 600 dp', () => {
      // A 360 dp phone: the same edges and buttons, with two gaps.
      const phone = 360 - 2 * 16 - 2 * 44 - 2 * 4;
      expect(block('daySlot')).toContain('marginLeft: t.spacing[1],');
      expect(split(600).switchW).toBeGreaterThanOrEqual(phone);
      // Only beside the days: a phone under 360 dp has less than the minimum to give.
      expect(read('components/schedule/ScheduleViewSwitcher.tsx')).toContain(
        'style={[styles.switcherFlex, dayChips && styles.switcherWithDays]}',
      );
    });

    it('shows all four days of a festival on a 673 dp unfolded phone', () => {
      const { daysW } = split(673);
      const gaps = 3 * 8;
      // Content of 40.6 dp plus padding is a chip of about 65 dp.
      expect(4 * dayChipWidth(40.6, (daysW - gaps) / 4, 12) + gaps).toBeLessThanOrEqual(daysW);
    });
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
