import { createElement, type ReactNode } from 'react';
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '@festie/shared/constants';
import ScheduleViewSwitcher from '../components/schedule/ScheduleViewSwitcher';

interface Pressable {
  accessibilityLabel?: string;
  accessibilityState?: { expanded?: boolean };
  onPress: () => void;
}
const pressables = vi.hoisted(() => [] as unknown[]);

vi.mock('../components/AppPressable', () => ({
  default: (props: { children?: ReactNode }) => {
    pressables.push(props);
    return null;
  },
}));
vi.mock('../components/SegmentedControl', () => ({ default: () => null }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../hooks/useTokens', () => {
  const token: object = new Proxy({}, { get: () => token });
  return { useTokens: () => token, MAX_FONT_SCALE: 1 };
});
vi.mock('../components/schedule/styles', () => ({ useStyles: () => ({}) }));
vi.mock('react-native', () => {
  const Pass = ({ children }: { children?: ReactNode }) => children ?? null;
  return { View: Pass, Text: Pass, TextInput: () => null };
});

const spies = {
  revealControls: vi.fn(),
  setShowFilters: vi.fn(),
  setSearchQuery: vi.fn(),
  setScheduleView: vi.fn(),
  setShowSearch: vi.fn(),
};

function filterButton(filtersActive: boolean, filtersOpen: boolean): Pressable {
  pressables.length = 0;
  renderToStaticMarkup(
    createElement(ScheduleViewSwitcher, {
      ...spies,
      filtersActive,
      filtersOpen,
      timesNotOut: false,
      hasFilterPanel: true,
      hPad: 0,
      searchOpen: false,
      searchQuery: '',
      showSearch: false,
      viewMode: 'cards',
      wide: false,
      dayChips: null,
    }),
  );
  return pressables.at(-1) as Pressable;
}

describe('filter toggle', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says filters are on, and a press leaves the filters and the panel alone', () => {
    const button = filterButton(true, true);
    expect(button.accessibilityLabel).toBe(COPY.schedule.filtersLocked);
    expect(button.accessibilityState).toEqual({ expanded: true });
    button.onPress();
    expect(spies.revealControls).toHaveBeenCalledTimes(1);
    expect(spies.setShowFilters).not.toHaveBeenCalled();
    expect(spies.setSearchQuery).not.toHaveBeenCalled();
    expect(spies.setShowSearch).not.toHaveBeenCalled();
  });

  it.each([
    [false, COPY.schedule.filtersShow, 1],
    [true, COPY.schedule.filtersHide, 0],
  ])('with no active filter still toggles the panel (open: %s)', (open, label, reveals) => {
    const button = filterButton(false, open);
    expect(button.accessibilityLabel).toBe(label);
    button.onPress();
    expect(spies.setShowFilters).toHaveBeenCalledTimes(1);
    expect(spies.revealControls).toHaveBeenCalledTimes(reveals);
  });
});
