import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PosterModel } from '@festie/shared/utils/dayPoster';
import PicksImageScreen from '../app/picks-image';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const token: object = new Proxy({}, { get: () => token });
  return {
    state,
    token,
    slots: [] as unknown[],
    effects: [] as (() => void)[],
    at: 0,
    /** True while the slower second render, which draws the preview, has not come yet. */
    behind: false,
    captured: [] as unknown[],
    onCapture: () => {},
    store: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(state), { getState: () => state }),
  };
});

// No React renderer in this node harness: state lives in slots, and each render() call is one render with its effects.
vi.mock('react', async (original) => {
  const same = (a: unknown[] | undefined, b: unknown[] | undefined) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const memo = (make: () => unknown, deps?: unknown[]) => {
    const slot = (h.slots[h.at++] ??= {}) as { deps?: unknown[]; value?: unknown };
    if (!same(slot.deps, deps)) Object.assign(slot, { deps, value: make() });
    return slot.value;
  };
  return {
    ...(await original<typeof import('react')>()),
    useMemo: memo,
    useCallback: (fn: unknown, deps?: unknown[]) => memo(() => fn, deps),
    useEffect: (run: () => void, deps?: unknown[]) => {
      memo(() => h.effects.push(run), deps);
    },
    useRef: (initial: unknown) => (h.slots[h.at++] ??= { current: initial }),
    useDeferredValue: (value: unknown, initial?: unknown) => {
      const slot = (h.slots[h.at++] ??= { value: initial }) as { value: unknown };
      if (!h.behind) slot.value = value;
      return slot.value;
    },
    useState: (initial: unknown) => {
      const at = h.at++;
      if (!(at in h.slots)) h.slots[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      return [
        h.slots[at],
        (next: unknown) => {
          h.slots[at] = typeof next === 'function' ? (next as (v: unknown) => unknown)(h.slots[at]) : next;
        },
      ];
    },
  };
});
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  ActivityIndicator: 'ActivityIndicator',
  Dimensions: { get: () => ({ width: 390, height: 844 }) },
  Modal: 'Modal',
  PixelRatio: { get: () => 3 },
  Platform: { OS: 'ios' },
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {}, setMany: async () => {} },
}));
vi.mock('react-native-view-shot', () => ({
  captureRef: async () => {
    h.onCapture();
    return 'image.png';
  },
}));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: async () => {} }));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-router', () => ({ Stack: { Screen: 'StackScreen' }, useLocalSearchParams: () => ({}) }));
vi.mock('react-native-safe-area-context', () => ({ initialWindowMetrics: null, useSafeAreaInsets: () => ({ top: 47, bottom: 34 }) }));
vi.mock('@festie/shared/stores', () => ({
  selectMyPicks: (s: { picks: unknown }) => s.picks,
  useAuthStore: h.store,
  useCrewStore: h.store,
  useFestivalDataStore: h.store,
  useFestivalStore: h.store,
  useUIStore: h.store,
}));
vi.mock('@festie/shared/services', () => ({ fetchPrintableSchedule: async () => '', mapErrorToUserMessage: () => '' }));
vi.mock('@festie/shared/hooks', () => ({ useCrewOverlapStatus: () => ({ status: 'ready', retry: () => {} }), useFestivalEnded: () => false }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => h.token,
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => ({ ...h.token, spacing: [0, 4, 8, 12, 16], iconSize: {}, colors: h.token }),
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: () => {}, warning: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/AppSwitch', () => ({ default: 'AppSwitch' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/SegmentedControl', () => ({ default: 'SegmentedControl' }));
vi.mock('../components/ScheduleImagePoster', () => ({ default: 'ScheduleImagePoster' }));
vi.mock('../components/LockscreenPoster', () => ({ default: 'LockscreenPoster' }));
vi.mock('../components/LockscreenOverlay', () => ({ default: 'LockscreenOverlay' }));

type Props = Record<string, unknown>;
type El = ReactElement<Props>;
const elements = (node: unknown): El[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const el = node as El;
  return [el, ...elements(el.props.children)];
};
const render = () => {
  h.at = 0;
  const tree = elements(PicksImageScreen());
  for (const run of h.effects.splice(0)) run();
  return tree;
};
const press = (label: string, handler = 'onPress') => {
  const el = render().find((e) => e.props.accessibilityLabel === label || e.props.label === label)!;
  return (el.props[handler] as () => void)();
};
const choose = (value: string) =>
  (render().find((e) => e.props.accessibilityLabel === 'Format')!.props.onChange as (v: string) => void)(value);
/** What the capture copy holds: the element that captureRef photographs. */
const copy = () => {
  const box = render().find((e) => e.type === 'View' && e.props.collapsable === false);
  return box ? elements(box.props.children) : [];
};
const words = (model: unknown) => (model as PosterModel).texts.map((t) => t.t);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const set = (id: string, artist: string, dayIndex: number) => ({ id, artist, stageId: 'k', startTime: '20:00', endTime: '21:00', dayIndex });

beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0));
  Object.assign(h, { slots: [], effects: [], at: 0, behind: false, captured: [] });
  h.onCapture = () => h.captured.push(...copy());
  Object.assign(h.state, {
    currentFestival: { id: 'f', name: 'Test Fest' },
    currentProfile: { id: 'p' },
    sets: [set('a', 'Alesso', 0), set('b', 'Kaskade', 1)],
    stages: [{ id: 'k', name: 'Main', color: '#00AEEF' }],
    days: ['Friday', 'Saturday'].map((label, i) => ({ id: `d${i}`, label, date: `2027-11-0${5 + i}`, dayIndex: i })),
    picks: { a: 'must', b: 'must' },
    selectedDay: 0,
    _festivalCachedAt: null,
    showToast: vi.fn(),
  });
  render();
  // The saved options arrive.
  await settle();
  render();
});

/** Taps Save, then renders after each step until the image is made. The preview stays behind all the time. */
async function save() {
  press('Save to Photos…');
  for (let i = 0; i < 20 && !h.captured.length; i++) {
    render();
    await settle();
  }
}

describe('Save image takes the choices on screen, not the preview', () => {
  it.each(['story', 'print'])('%s: Save directly after a day change saves the new day', async (shape) => {
    choose(shape);
    const preview = () => render().find((e) => e.type === 'ScheduleImagePoster')!;
    expect(words(preview().props.model)).toContain('Alesso');
    h.behind = true;
    press('Saturday');
    expect(words(preview().props.model)).toContain('Alesso');
    await save();
    expect(h.captured).toHaveLength(1);
    expect(words((h.captured[0] as El).props.model)).toContain('Kaskade');
    expect(words((h.captured[0] as El).props.model)).not.toContain('Alesso');
  });

  it('Save directly after a change from Lock screen to Story saves the Story', async () => {
    h.behind = true;
    choose('story');
    await save();
    expect(h.captured.map((e) => (e as El).type)).toEqual(['ScheduleImagePoster']);
    expect(words((h.captured[0] as El).props.model)).toContain('Alesso');
  });

  it('lock screen: Save directly after a day change saves the new day', async () => {
    h.behind = true;
    press('Saturday');
    await save();
    const { page } = (h.captured[0] as El).props as { page: { poster: PosterModel } };
    expect(words(page.poster)).toContain('Kaskade');
  });

  it('waits until the picture is there, however many frames that takes', async () => {
    choose('story');
    let photographed = false;
    h.onCapture = () => {
      photographed = true;
    };
    press('Save to Photos…');
    render();
    // Many frames pass, and React has not drawn the capture copy yet.
    for (let i = 0; i < 12; i++) await settle();
    expect(photographed).toBe(false);
    render();
    for (let i = 0; i < 6; i++) await settle();
    expect(photographed).toBe(true);
  });
});

describe('the day that the screen opens on', () => {
  /** Opens the screen anew at this moment, Friday being the day last viewed. */
  const openAt = async (iso: string) => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(iso).getTime());
    Object.assign(h, { slots: [], effects: [] });
    render();
    await settle();
    return render();
  };
  afterEach(() => vi.restoreAllMocks());

  it.each(['story', 'print'])('%s: the next day with picks once the picks of the selected day have ended', async (shape) => {
    const shown = () => words(render().find((e) => e.type === 'ScheduleImagePoster')!.props.model);
    await openAt('2027-11-05T12:40:00');
    choose(shape);
    expect(shown()).toContain('Alesso');
    await openAt('2027-11-06T12:40:00');
    choose(shape);
    expect(shown()).toContain('Kaskade');
    expect(shown()).not.toContain('Alesso');
  });

  it('lock screen: the same day as the other shapes', async () => {
    await openAt('2027-11-06T12:40:00');
    const page = render().find((e) => e.type === 'LockscreenPoster')!.props.page as { poster: PosterModel };
    expect(words(page.poster)).toContain('Kaskade');
    expect(words(page.poster)).not.toContain('Alesso');
  });
});

const said = () => render().filter((e) => e.type === 'Text').map((e) => e.props.children);

describe('what the screen says about the days', () => {
  const NONE = 'You have no picks yet.';
  const NO_TIMES = 'None of your picks have a set time yet, so there is nothing to draw.';

  it.each(['lockscreen', 'story', 'print'])('%s: tells no picks at all from picks without a time', (shape) => {
    choose(shape);
    h.state.picks = {};
    expect(said()).toContain(NONE);
    expect(said()).not.toContain(NO_TIMES);
    Object.assign(h.state, { picks: { a: 'must' }, sets: [{ ...set('a', 'Alesso', 0), startTime: '' }, set('b', 'Kaskade', 1)] });
    expect(said()).toContain(NO_TIMES);
    expect(said()).not.toContain(NONE);
  });

  it('a day whose picks have no time does not say "no picks"', () => {
    Object.assign(h.state, { picks: { a: 'must' }, sets: [{ ...set('a', 'Alesso', 0), startTime: '' }, set('b', 'Kaskade', 1)] });
    expect(said()).toEqual(expect.arrayContaining(['Friday (no set times yet)', 'Saturday (no picks)']));
  });

  it('with all days, the line under the preview names the day of the image on screen', () => {
    const line = () => said().find((text) => String(text).includes('Image 1 of 2'));
    press('All days');
    expect(line()).toMatch(/^Friday · Image 1 of 2 · /);
  });
});

describe('the line that explains the share menu', () => {
  const HINT = 'Then tap Save Image in the share menu.';
  /** Renders until the share menu has closed and Save is back. */
  const finish = async () => {
    for (let i = 0; i < 6; i++) {
      await settle();
      render();
    }
  };

  it.each(['lockscreen', 'story', 'print'])('%s: shows until the first save, and then for no shape', async (shape) => {
    choose(shape);
    expect(said()).toContain(HINT);
    await save();
    await finish();
    for (const next of ['lockscreen', 'story', 'print']) {
      choose(next);
      expect(said()).not.toContain(HINT);
    }
  });

  it('stays, with a message, when the image could not be made, and Save works again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    h.onCapture = () => {
      h.captured.push('tried');
      throw new Error('No space left on device');
    };
    await save();
    await finish();
    expect(h.state.showToast).toHaveBeenCalledWith(expect.stringContaining("Couldn't make the image."), { kind: 'error' });
    expect(said()).toContain(HINT);
    Object.assign(h, { captured: [], onCapture: () => h.captured.push(...copy()) });
    await save();
    expect(h.captured).toHaveLength(1);
  });
});
