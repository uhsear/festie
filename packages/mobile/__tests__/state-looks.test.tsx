// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { CLOTH_PATH, FLAG_PLANTS_MS, FLAG_STANDS_MS, POLE_PATH } from '@festie/shared/brand/flagPlants';
import EmptyState from '../components/EmptyState';
import FlagPlants from '../components/FlagPlants';
import LivingFlag from '../components/LivingFlag';

const h = vi.hoisted(() => ({
  reduce: false,
  lowPowerMode: false,
  effects: [] as (() => void | (() => void))[],
  timings: [] as number[],
  success: vi.fn(),
  announce: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useEffect: (fn: () => void | (() => void)) => void h.effects.push(fn),
}));
vi.mock('react-native', () => {
  const Box = ({ children, importantForAccessibility }: { children: ReactNode; importantForAccessibility?: string }) => (
    <div data-a11y={importantForAccessibility}>{children}</div>
  );
  return {
    AccessibilityInfo: { announceForAccessibility: h.announce },
    Platform: { OS: 'ios' },
    ScrollView: Box,
    View: Box,
    Text: ({ style, children }: { style: unknown; children: ReactNode }) => <p data-role={([style].flat()[0] as { role?: string }).role}>{children}</p>,
    useWindowDimensions: () => ({ height: 844, fontScale: 1 }),
  };
});
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children: ReactNode }) => children, createAnimatedComponent: () => () => '[flag]' },
  Easing: { linear: 'linear', bezierFn: () => (x: number) => x },
  cancelAnimation: vi.fn(),
  useAnimatedProps: () => ({}),
  useAnimatedStyle: (style: () => object) => style(),
  useSharedValue: (value: number) => ({ value }),
  withTiming: (to: number) => {
    h.timings.push(to);
    return to;
  },
}));
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: () => void) => fn() }));
vi.mock('react-native-svg', () => ({
  default: ({ children }: { children: ReactNode }) => children,
  Path: ({ d }: { d: string }) => <path d={d} />,
  Ellipse: () => <i />,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('../components/Button', () => ({
  default: ({ label, variant = 'primary' }: { label: string; variant?: string }) => <button data-kind={variant}>{label}</button>,
}));
vi.mock('../components/Picture', () => ({ default: ({ name }: { name: string }) => <img alt={name} /> }));
vi.mock('../hooks/useTokens', async () => {
  const { colors, spacing } = await import('@festie/shared/tokens');
  const t = { colors, spacing };
  return {
    makeStyles: (make: (tokens: typeof t) => object) => () => make(t),
    typeStyle: (role: string) => ({ role }),
    typeScaleCap: () => 1.4,
    useLargeText: () => false,
    useTokens: () => t,
  };
});
// A server render reads the first state of a zustand store, so the test gives the flag itself.
vi.mock('@festie/shared/stores', () => ({ useFestivalModeStore: (pick: (s: object) => unknown) => pick({ lowPowerMode: h.lowPowerMode }) }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ success: h.success }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => h.reduce }));

function mount(element: ReactElement): { html: string; unmount: () => void } {
  const html = renderToStaticMarkup(element) as string;
  const cleanups = h.effects.map((run) => run());
  return { html, unmount: () => cleanups.forEach((clean) => clean?.()) };
}

beforeEach(() => {
  h.reduce = false;
  h.lowPowerMode = false;
  h.effects = [];
  h.timings = [];
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

describe('FlagPlants', () => {
  it('draws the pole and the cloth, hidden from screen readers, and taps once when the pole stands', () => {
    const { html } = mount(<FlagPlants />);
    expect(html).toContain('data-a11y="no-hide-descendants"');
    expect(html).toContain(POLE_PATH);
    expect(html).toContain(CLOTH_PATH);
    expect(h.timings).toEqual([FLAG_PLANTS_MS]);
    vi.advanceTimersByTime(FLAG_STANDS_MS - 1);
    expect(h.success).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(h.success).toHaveBeenCalledTimes(1);
  });

  it('does not tap for a page that is gone', () => {
    mount(<FlagPlants />).unmount();
    vi.advanceTimersByTime(5000);
    expect(h.success).not.toHaveBeenCalled();
  });

  it('stands at once with Reduce Motion', () => {
    h.reduce = true;
    mount(<FlagPlants />);
    expect(h.timings).toEqual([]);
  });
});

describe('LivingFlag in low-power mode', () => {
  it('keeps the breeze still, because it is a loop, and still plays one gust', () => {
    h.lowPowerMode = true;
    mount(<LivingFlag size={48} color="aqua" motion="breeze" />);
    expect(h.timings).toEqual([]);
    h.effects = [];
    mount(<LivingFlag size={48} color="aqua" motion="gust" />);
    expect(h.timings).toHaveLength(1);
  });
});

describe('EmptyState', () => {
  const action = { label: 'Try again', onPress: vi.fn() };

  it('shows words and a filled button for a failed load, announces it and draws no picture', () => {
    const { html } = mount(<EmptyState illustration="loadError" title="No luck" action={action} />);
    expect(html).not.toContain('<img');
    expect(html).toContain('<button data-kind="primary">Try again</button>');
    expect(h.announce).toHaveBeenCalledWith('No luck');
  });

  it('shows the picture of a page that is empty, or the drawing of the caller in its place', () => {
    expect(mount(<EmptyState illustration="crew" title="No crew" />).html).toContain('alt="crew"');
    const { html } = mount(<EmptyState illustration="crew" art={<b>art</b>} title="You are in" />);
    expect(html).toContain('<b>art</b>');
    expect(html).not.toContain('<img');
  });

  it.each([{ compact: true }, { filtered: true }])('shows words and a quiet button only with %o', (look) => {
    const { html } = mount(<EmptyState {...look} illustration="lineup" art={<b>art</b>} title="Nothing" action={action} />);
    expect(html).not.toMatch(/<img|<b>/);
    expect(html).toContain('<button data-kind="utility">');
  });

  it('titles a page of its own one step larger, and puts the help line last', () => {
    const { html } = mount(<EmptyState page title="Gone" action={action} help="Ask for a new link." />);
    expect(html).toContain('data-role="display-lg"');
    expect(html.indexOf('Ask for a new link.')).toBeGreaterThan(html.indexOf('<button'));
    expect(mount(<EmptyState title="Gone" />).html).toContain('data-role="heading"');
  });
});
