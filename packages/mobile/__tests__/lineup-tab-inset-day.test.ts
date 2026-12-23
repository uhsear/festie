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

describe('Cards group headers name the day', () => {
  const lineup = read('app/(tabs)/index.tsx');
  const rows = lineup.slice(lineup.indexOf('const nextRows ='), lineup.indexOf('const rows ='));

  it('prefixes every set group with the short day, in a festival of more than one day', () => {
    expect(lineup).toMatch(
      /const dayPrefix = days\.length > 1 && selectedDayInfo \? `\$\{formatDayChip\(selectedDayInfo\)\.short\} · ` : '';/,
    );
    expect(rows).toContain('label: dayPrefix + g.label');
    // In the memo dependencies too, or the headers keep the old day.
    expect(rows.match(/\bdayPrefix\b/g)).toHaveLength(2);
  });

  it('leaves the acts with no day unprefixed', () => {
    expect(rows).toContain("key: 'group-lineup-tba', label: stages.length === 0 ? COPY.tba.time : COPY.tba.group");
  });
});

describe('Lineup settle-up shortcut', () => {
  it('reads a balance only for the crew of a festival that is not archived', () => {
    expect(read('app/(tabs)/index.tsx')).toMatch(/const myBalance =\s+festivalCrew && !readOnly \? /);
  });
});
