// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { duration } from '@festie/shared/tokens';
import { PlantedFlag } from '../components/LivingFlag';
import LoadingState from '../components/LoadingState';

interface Timing {
  to: number;
  done?: (finished: boolean) => void;
}

const h = vi.hoisted(() => ({
  focused: true,
  effects: [] as (() => void | (() => void))[],
  timings: [] as Timing[],
  withDelay: vi.fn(),
  cancelAnimation: vi.fn(),
  success: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useEffect: (fn: () => void | (() => void)) => void h.effects.push(fn),
}));
vi.mock('react-native', () => ({
  ActivityIndicator: () => '[spinner]',
  Text: ({ children }: { children: ReactNode }) => children,
  View: (p: { accessibilityRole?: string; accessibilityLabel?: string; children: ReactNode }) => (
    <section role={p.accessibilityRole} aria-label={p.accessibilityLabel}>
      {p.children}
    </section>
  ),
}));
vi.mock('react-native-reanimated', () => ({
  default: {
    View: ({ style, children }: { style: object; children: ReactNode }) => {
      const { opacity } = Object.assign({}, ...[style].flat()) as { opacity: number };
      return <div style={{ opacity }}>{children}</div>;
    },
    createAnimatedComponent: () => () => '[flag]',
  },
  Easing: { linear: 'linear', bezierFn: () => (x: number) => x },
  ReduceMotion: { Never: 'never' },
  cancelAnimation: h.cancelAnimation,
  useAnimatedProps: () => ({}),
  useAnimatedStyle: (style: () => object) => style(),
  useSharedValue: (value: number) => ({ value }),
  withDelay: h.withDelay,
  withTiming: (to: number, _config: object, done?: Timing['done']) => {
    h.timings.push({ to, done });
    return to;
  },
}));
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: () => void) => fn() }));
vi.mock('react-native-svg', () => ({ default: ({ children }: { children: ReactNode }) => children, Path: () => null }));
vi.mock('expo-router', () => ({ useIsFocused: () => h.focused }));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({ colors: { accent: { aqua: 'aqua' } } }),
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ success: h.success }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));

/** The first frame, then the effects. Returns the markup and what an unmount runs. */
function mount(element: ReactElement): { html: string; unmount: () => void } {
  const html = renderToStaticMarkup(element) as string;
  const cleanups = h.effects.map((run) => run());
  return { html, unmount: () => cleanups.forEach((clean) => clean?.()) };
}

beforeEach(() => {
  h.focused = true;
  h.effects = [];
  h.timings = [];
  vi.clearAllMocks();
});

describe('LoadingState', () => {
  it('names the wait at once on the outer box and hides the picture for the first 300 ms', () => {
    const { html } = mount(<LoadingState label="Loading crews" />);
    expect(html).toBe(
      '<section role="progressbar" aria-label="Loading crews"><div style="opacity:0">[flag]Loading crews</div></section>',
    );
    expect(h.withDelay.mock.calls).toEqual([[300, 1, 'never']]);
  });

  it('waves the flag on the visible screen and keeps it still on a hidden tab', () => {
    mount(<LoadingState />);
    // The picture's own fade to 1, then the breeze clock.
    expect(h.timings.map((x) => x.to)).toEqual([1, 60_000]);
    h.focused = false;
    h.effects = [];
    h.timings = [];
    expect(mount(<LoadingState />).html).toContain('[flag]');
    expect(h.timings.map((x) => x.to)).toEqual([1]);
  });

  it('draws the small spinner instead of the flag when compact, after the same wait', () => {
    const { html } = mount(<LoadingState compact />);
    expect(html).toBe('<section role="progressbar" aria-label="Loading"><div style="opacity:0">[spinner]</div></section>');
    expect(h.withDelay.mock.calls).toEqual([[300, 1, 'never']]);
  });
});

describe('PlantedFlag', () => {
  it('already stands, with no fall and no tap, when it is not planting', () => {
    const { html } = mount(<PlantedFlag size={48} color="aqua" planting={false} />);
    expect(html).toBe('<div style="opacity:1">[flag]</div>');
    expect(h.timings).toEqual([]);
    expect(h.success).not.toHaveBeenCalled();
  });

  it('taps once, when the fall has finished', () => {
    const { html } = mount(<PlantedFlag size={48} color="aqua" planting />);
    expect(html).toBe('<div style="opacity:0">[flag]</div>');
    expect(h.timings.map((x) => x.to)).toEqual([duration.med]);
    expect(h.success).not.toHaveBeenCalled();
    h.timings[0]!.done!(true);
    expect(h.success).toHaveBeenCalledTimes(1);
  });

  it('does not tap when walking away cancels the fall', () => {
    const { unmount } = mount(<PlantedFlag size={48} color="aqua" planting />);
    unmount();
    expect(h.cancelAnimation).toHaveBeenCalled();
    h.timings[0]!.done!(false);
    expect(h.success).not.toHaveBeenCalled();
  });
});
