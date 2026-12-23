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
