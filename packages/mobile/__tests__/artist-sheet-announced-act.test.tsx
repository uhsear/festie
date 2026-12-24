// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ArtistSheetHost from '../components/ArtistSheetHost';

type Part = { children?: ReactNode };
type Pill = Part & { accessibilityLabel: string; accessibilityState: { selected: boolean }; onPress: () => void };

const mocks = vi.hoisted(() => {
  const token: object = new Proxy({}, { get: () => token });
  return {
    token,
    readOnly: false,
    priority: null as string | null,
    festival: {} as Record<string, unknown>,
    pills: [] as Pill[],
    clear: vi.fn(),
    setPriority: vi.fn(() => Promise.resolve()),
    host: ({ children }: Part) => children ?? null,
    none: { default: () => null },
  };
});

const target = {
  title: 'Ada',
  entryId: 'lu-1',
  artists: [{ name: 'Ada', genres: ['house'], links: { soundcloud: 'https://soundcloud.com/ada' } }],
};

vi.mock('react-native', () => ({ Linking: {}, Platform: { OS: 'ios' }, ScrollView: mocks.host, Text: mocks.host, View: mocks.host }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('expo-router', () => ({ useSegments: () => ['(tabs)'] }));
vi.mock('@festie/shared/stores', () => ({
  useFestivalDataStore: (selector: (s: object) => unknown) => selector(mocks.festival),
}));
vi.mock('@festie/shared/stores/uiStore', () => ({ useUIStore: {} }));
vi.mock('@festie/shared/stores/artistSheetStore', () => ({
  useArtistSheetStore: (selector: (s: object) => unknown) => selector({ isOpen: true, target, close: () => {} }),
}));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => mocks.readOnly }));
vi.mock('@festie/shared/hooks/useInterest', () => ({
  useInterest: () => ({ priority: mocks.priority, setPriority: mocks.setPriority }),
}));
vi.mock('@festie/shared/hooks/usePickClear', () => ({ useInterestClear: () => mocks.clear }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: () => () => mocks.token,
  typeStyle: () => ({}),
  useTokens: () => mocks.token,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: () => {} }) }));
vi.mock('../lib/undoNotifier', () => ({ undoNotifier: {} }));
vi.mock('../components/AppPressable', () => ({ default: mocks.host }));
vi.mock('../components/ArtistLinkPill', () => ({ default: ({ label }: { label: string }) => `[${label}]` }));
vi.mock('../components/Avatar', () => mocks.none);
vi.mock('../components/PriorityIcon', () => ({ default: () => null }));
vi.mock('../components/PressableScale', () => ({
  default: (props: Pill) => {
    mocks.pills.push(props);
    return props.children;
  },
}));
vi.mock('../components/SetCardMobile', () => ({ PickControl: ({ myPick }: { myPick: string }) => `[locked ${myPick}]` }));
vi.mock('../components/SheetShell', () => ({ default: mocks.host }));
vi.mock('../components/SpotifyAttribution', () => mocks.none);

const DAYS = [
  { label: 'Friday', date: '2099-04-24' },
  { label: 'Saturday', date: '2099-04-25' },
];

const open = (dayDate: string | null, sets: object[] = []) => {
  mocks.festival = { sets, days: DAYS, currentFestival: { lineup: [{ id: 'lu-1', artists: target.artists, dayDate }] } };
  mocks.pills = [];
  return renderToStaticMarkup(<ArtistSheetHost />) as string;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readOnly = false;
  mocks.priority = null;
});

describe('artist sheet for an announced act', () => {
  it('says which day the act plays and that the time is not out', () => {
    expect(open('2099-04-24')).toContain('Friday · Time TBA');
    expect(open(null)).toContain('Stage and time TBA');
    // A day the festival no longer has counts as no day.
    expect(open('2099-04-30')).toContain('Stage and time TBA');
  });

  it('does not say the time is TBA for a marked act that already has a set', () => {
    const set = (artist: string) => ({ id: 's1', dayIndex: 0, startTime: '22:00', artists: [{ name: artist }] });
    for (const dayDate of ['2099-04-24', null]) {
      const html = open(dayDate, [set('Ada')]);
      expect(html).toContain('Ada');
      expect(html).not.toMatch(/time TBA/i);
    }
    // Another act's set does not count.
    expect(open('2099-04-24', [set('Bo')])).toContain('Friday · Time TBA');
  });

  it('offers Must, Want and Maybe at once, between the name and the links', () => {
    const html = open('2099-04-24');
    expect(mocks.pills.map((pill) => pill.accessibilityLabel)).toEqual(['Must See, Ada', 'Want to See, Ada', 'Maybe, Ada']);
    const at = ['Ada', 'Must', 'Maybe', '[SoundCloud]'].map((text) => html.indexOf(text));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('sets a new pick, and clears the current one through Undo', () => {
    mocks.priority = 'maybe';
    open(null);
    expect(mocks.pills.map((pill) => pill.accessibilityState.selected)).toEqual([false, false, true]);
    mocks.pills[0]!.onPress();
    expect(mocks.setPriority).toHaveBeenCalledExactlyOnceWith('must');
    expect(mocks.clear).not.toHaveBeenCalled();
    mocks.pills[2]!.onPress();
    expect(mocks.clear).toHaveBeenCalledExactlyOnceWith('lu-1', 'Ada');
    expect(mocks.setPriority).toHaveBeenCalledTimes(1);
  });

  it('only shows the pick once the festival is archived, and nothing without one', () => {
    mocks.readOnly = true;
    expect(open(null)).not.toContain('locked');
    mocks.priority = 'must';
    expect(open(null)).toContain('[locked must]');
    expect(mocks.pills).toEqual([]);
  });
});
