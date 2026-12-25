// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactElement, type ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { FESTIE_MARK_PATH } from '@festie/shared/brand';
import { ARROW_PATH } from '@festie/shared/brand/arrowFlag';
import { colors, colorsDaylight, durationCelebration } from '@festie/shared/tokens';
import GuideRing, {
  GuideLandmarks,
  GuideSpot,
  discFills,
  fanPath,
  guideRingRadius,
  landmarkAlphas,
  spotAlpha,
  turnAlpha,
  turnSize,
  useGuideTurn,
  wrap180,
  type GuideAim,
  type GuideTurn,
} from '../components/guide/GuideRing';
import GuideArrow, { ARROW_OF_RING } from '../components/guide/GuideArrow';
import GuideArrival, { LAND_MS, arrivalFrame } from '../components/guide/GuideArrival';
import { GuideDial, GuideEight, GuideNear, GuidePerson, GuideSearch, eightAt, type GuideMark } from '../components/guide/GuidePictures';

interface Timing {
  to: number;
  ms: number;
  reduceMotion?: string;
  done?: (finished: boolean) => void;
}

const h = vi.hoisted(() => ({
  theme: 'stage' as 'stage' | 'daylight',
  reduce: false,
  effects: [] as (() => void | (() => void))[],
  timings: [] as Timing[],
  reactions: [] as (() => void)[],
  shared: [] as { value: unknown }[],
  /** The value an animation has while it runs. Undefined: it is at its end at once. */
  running: undefined as number | undefined,
  /** What useState kept from an earlier render. */
  kept: undefined as unknown,
  cancelAnimation: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useEffect: (fn: () => void | (() => void)) => void h.effects.push(fn),
  useEffectEvent: (fn: unknown) => fn,
  useState: (first: unknown) => [h.kept ?? first, vi.fn()],
}));

type Props = Record<string, unknown> & { children?: ReactNode };
const flat = (style: unknown): object => Object.assign({}, ...[style].flat(5).filter(Boolean));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: (s: object) => s },
  useWindowDimensions: () => ({ fontScale: 1 }),
  View: ({ style, children, accessibilityElementsHidden, importantForAccessibility, pointerEvents }: Props) => (
    <div data-style={JSON.stringify(flat(style))} data-hidden={accessibilityElementsHidden ? `${importantForAccessibility} ${pointerEvents}` : undefined}>
      {children}
    </div>
  ),
  Text: ({ children }: Props) => <span>{children}</span>,
}));
vi.mock('react-native-svg', () => {
  const part = (tag: string) =>
    function Part({ children, animatedProps, ...rest }: Props) {
      return createElement(tag, { 'data-p': JSON.stringify({ ...rest, ...(animatedProps as object) }) }, children);
    };
  return { default: part('svg'), Path: part('path'), Circle: part('circle'), Ellipse: part('ellipse'), Rect: part('rect'), G: part('g'), Text: part('text') };
});
vi.mock('react-native-reanimated', () => ({
  default: {
    View: ({ style, children }: Props) => <div data-style={JSON.stringify(flat(style))}>{children}</div>,
    createAnimatedComponent: (c: unknown) => c,
  },
  Easing: { linear: 'linear', bezier: () => 'curve', bezierFn: () => (x: number) => x },
  ReduceMotion: { Never: 'never' },
  cancelAnimation: h.cancelAnimation,
  useAnimatedProps: (fn: () => object) => fn(),
  useAnimatedStyle: (fn: () => object) => fn(),
  useDerivedValue: (fn: () => unknown) => ({
    get value() {
      return fn();
    },
  }),
  useAnimatedReaction: (prepare: () => unknown, react: (now: unknown) => void) => void h.reactions.push(() => react(prepare())),
  useSharedValue: (value: unknown) => {
    h.shared.push({ value });
    return h.shared.at(-1);
  },
  withSequence: (...steps: unknown[]) => steps[0],
  withTiming: (to: number, config: { duration: number; reduceMotion?: string }, done?: Timing['done']) => {
    h.timings.push({ to, ms: config.duration, reduceMotion: config.reduceMotion, done });
    return h.running ?? to;
  },
}));
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: () => void) => fn() }));
vi.mock('@festie/shared/stores', () => ({ useUIStore: (pick: (s: object) => unknown) => pick({ theme: h.theme }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => h.reduce }));

const sv = <T,>(value: T) => ({ value }) as unknown as SharedValue<T>;
const AIM: GuideAim = { trust: 'sure', onCourse: false, lowPower: false, sos: false };
const turnOf = (off: number, heading = 0): GuideTurn => ({ off: sv(off), heading: sv(heading) });
const unescape = (html: string) => html.replaceAll('&quot;', '"');
const render = (element: ReactElement): string => unescape(renderToStaticMarkup(element) as string);
/** The first frame, then the effects. Returns the markup and what an unmount runs. */
function mount(element: ReactElement): { html: string; unmount: () => void } {
  const html = render(element);
  const cleanups = h.effects.map((run) => run());
  return { html, unmount: () => cleanups.forEach((clean) => clean?.()) };
}
const drawings = (html: string, tag: string): Record<string, unknown>[] =>
  [...html.matchAll(new RegExp(`<${tag} data-p='?"(\\{.*?\\})"[ >]`, 'g'))].map((m) => JSON.parse(m[1]!) as Record<string, unknown>);

beforeEach(() => {
  Object.assign(h, { theme: 'stage', reduce: false, effects: [], timings: [], reactions: [], shared: [], running: undefined, kept: undefined });
  vi.clearAllMocks();
});

describe('the size of the face', () => {
  it('keeps the arrow at 120 dp or more, on every phone and with almost no room', () => {
    for (const width of [320, 390, 430, 768, 1024]) {
      for (const free of [0, 100, 160, 240, 420, 700]) expect(guideRingRadius(width, free) * ARROW_OF_RING * 2).toBeGreaterThanOrEqual(120);
    }
    expect(guideRingRadius(390, 460)).toBe(157);
    expect(guideRingRadius(1024, 900)).toBe(168);
  });
});

describe('angles', () => {
  it('goes the short way across north and keeps "no direction"', () => {
    expect(wrap180(10 - 350)).toBe(20);
    expect(wrap180(350 - 10)).toBe(-20);
    expect(wrap180(180)).toBe(-180);
    expect(wrap180(-725)).toBe(-5);
    expect(wrap180(NaN)).toBeNaN();
  });

  it('keeps the arc on its side while the hand sways behind the target', () => {
    expect(turnSize(178, 1)).toBe(178);
    expect(turnSize(-178, 1)).toBe(182);
    expect(turnSize(-178, -1)).toBe(178);
    expect(turnSize(-30, 1)).toBe(0);
    expect(turnSize(NaN, 1)).toBe(0);
    expect([20, 40, 45, 170].map(turnAlpha)).toEqual([0, 0, 1, 1]);
  });

  it('brings the place in only when it is close', () => {
    expect([200, 110, 85, 0].map((m) => spotAlpha(m, 'meeting-point'))).toEqual([0, 0, 1, 1]);
    expect(spotAlpha(135, 'stage')).toBe(0);
    expect(spotAlpha(NaN, 'stage')).toBe(0);
  });

  it('draws the fan to both sides of the top', () => {
    const [left, , right] = [...fanPath(100, 30).matchAll(/-?[\d.]+(?:e-?\d+)? -?[\d.]+/g)].map((m) => m[0].split(' ').map(Number));
    expect(left![0]).toBeCloseTo(-50);
    expect(left![1]).toBeCloseTo(-86.6, 1);
    expect(right).toBeDefined();
  });
});

describe('landmarkAlphas', () => {
  const clear = 30;
  it('shows three names at most, the first in the list first, and never two close together', () => {
    expect(landmarkAlphas([60, 90, 130, 170, 210, 250], 0, 0, clear, 0)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(landmarkAlphas([60, 80, 130], 0, 0, clear, 0)).toEqual([1, 0, 1]);
    expect(landmarkAlphas([170, -170], 0, 0, clear, 0)).toEqual([1, 0]);
  });

  it('keeps the gap, the tip of the arrow and the fan clear', () => {
    expect(landmarkAlphas([31, -31, 0], 0, 180, clear, 0)).toEqual([0, 0, 0]);
    expect(landmarkAlphas([90], 0, 100, clear, 0)).toEqual([0]);
    expect(landmarkAlphas([90], 0, 40, clear, 0)).toEqual([1]);
    expect(landmarkAlphas([90], 0, 40, clear, 40)).toEqual([0]);
  });

  it('fades a name at the border, turns with the phone and shows none without a direction', () => {
    expect(landmarkAlphas([34], 0, 180, clear, 0)).toEqual([0.5]);
    expect(landmarkAlphas([10], 280, 0, clear, 0)).toEqual([1]);
    expect(landmarkAlphas([90], NaN, NaN, clear, 0)).toEqual([0]);
    expect(landmarkAlphas([NaN], 0, 0, clear, 0)).toEqual([0]);
  });
});

describe('useGuideTurn', () => {
  let turn: GuideTurn;
  const bearing = sv(30);
  const heading = sv(350);
  function Probe() {
    turn = useGuideTurn(bearing, heading);
    return null;
  }

  it('follows the hand in each frame', () => {
    bearing.value = 30;
    heading.value = 350;
    render(<Probe />);
    expect([turn.off.value, turn.heading.value]).toEqual([40, 350]);
    heading.value = 20;
    expect([turn.off.value, turn.heading.value]).toEqual([10, 20]);
    heading.value = NaN;
    expect(turn.off.value).toBeNaN();
  });

  it('with Reduce Motion holds the angle for 400 ms, also when the phone skips animations, then takes the last one', () => {
    h.reduce = true;
    bearing.value = 0;
    heading.value = 0;
    render(<Probe />);
    const react = h.reactions[0]!;
    const rest = h.shared[1]!;
    h.running = 0.5;
    react();
    expect(turn.off.value).toBe(0);
    expect(h.timings).toEqual([{ to: 0, ms: 400, reduceMotion: 'never', done: undefined }]);
    bearing.value = 50;
    react();
    bearing.value = 60;
    react();
    expect(turn.off.value).toBe(0);
    rest.value = 0;
    react();
    expect(turn.off.value).toBe(60);
    // The hand is still: no new clock.
    rest.value = 0;
    react();
    expect(h.timings).toHaveLength(2);
  });
});

describe('the arrow', () => {
  const arrow = (aim: Partial<GuideAim>, off = 60) => {
    const html = render(<GuideArrow radius={150} aim={{ ...AIM, ...aim }} turn={turnOf(off)} door={sv(14)} />);
    const [solid, cut, hollow] = [...html.matchAll(/"opacity":([\d.]+)\}"><svg/g)].map((m) => Number(m[1]));
    return { html, solid, cut, hollow, paths: drawings(html, 'path') };
  };

  it('is solid when sure, an outline when rough, and dark only on the full disc', () => {
    expect(arrow({})).toMatchObject({ solid: 1, cut: 0, hollow: 0 });
    expect(arrow({ onCourse: true })).toMatchObject({ solid: 1, cut: 1, hollow: 0 });
    expect(arrow({ trust: 'rough' })).toMatchObject({ solid: 0, cut: 0, hollow: 1 });
    expect(arrow({ trust: 'rough', onCourse: true })).toMatchObject({ solid: 0, cut: 0, hollow: 1 });
    expect(arrow({ onCourse: true, lowPower: true })).toMatchObject({ solid: 1, cut: 0, hollow: 0 });
    expect(discFills({ ...AIM, trust: 'rough', onCourse: true })).toBe(false);
  });

  it('is the plain arrow, never the logo, in the colours of the theme', () => {
    const { paths } = arrow({});
    expect(paths.map((p) => p.d)).toEqual([ARROW_PATH, ARROW_PATH, ARROW_PATH]);
    expect(paths.map((p) => p.fill)).toEqual([colors.accent.aqua, colors.text.onLightAccent, colors.bg.primary]);
    expect(arrow({ sos: true }).paths.map((p) => p.fill)).toEqual([colors.accent.coral, colors.text.onAccent, colors.bg.primary]);
    h.theme = 'daylight';
    expect(arrow({}).paths.map((p) => p.fill)).toEqual([colorsDaylight.accent.aqua, colorsDaylight.text.onLightAccent, colorsDaylight.bg.primary]);
  });

  it('shows the real angle, rests straight inside the door, and hides without a direction', () => {
    expect(arrow({}, 60).html).toContain('"opacity":1,"transform":[{"rotate":"60deg"}]');
    expect(arrow({}, 5).html).toContain('"rotate":"0deg"');
    expect(arrow({}, NaN).html).toContain('"opacity":0,"transform":[{"rotate":"0deg"}]');
  });
});

describe('the ring and what stands round it', () => {
  const ring = (aim: Partial<GuideAim>, off = 90) =>
    render(<GuideRing radius={150} aim={{ ...AIM, ...aim }} turn={turnOf(off)} door={sv(14)} spread={sv(40)} beats={0} />);
  const fan = (html: string) => Number(/"opacity":([\d.]+),"transform":\[\{"rotate/.exec(html)![1]);
  const arcAlpha = (html: string) => Number(/"opacity":([\d.]+),"transform":\[\{"scaleX/.exec(html)![1]);
  const disc = (html: string) => Number(/"backgroundColor":"#00e8d0","opacity":([\d.]+)/.exec(html)![1]);

  it('fills only when sure and on course, shows the fan only when rough and the arc only when sure and off course', () => {
    const read = (aim: Partial<GuideAim>) => [disc(ring(aim)), fan(ring(aim)), arcAlpha(ring(aim))];
    expect(read({})).toEqual([0, 0, 1]);
    expect(read({ onCourse: true })).toEqual([1, 0, 0]);
    expect(read({ trust: 'rough' })).toEqual([0, 1, 0]);
    expect(read({ trust: 'rough', onCourse: true })).toEqual([0, 1, 0]);
    expect(read({ onCourse: true, lowPower: true })).toEqual([0, 0, 0]);
  });

  it('draws nothing that is not a number and points nowhere without a direction', () => {
    const html = ring({ trust: 'rough' }, NaN);
    expect(html).not.toContain('NaN');
    expect(fan(html)).toBe(0);
    expect(arcAlpha(ring({}, NaN))).toBe(0);
  });

  it('swells for a new pulse, not for the pulses before it, and not with Reduce Motion', () => {
    const swells = (beats: number) => {
      h.effects = [];
      h.timings = [];
      mount(<GuideRing radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(9)} beats={beats} />);
      return h.timings.filter((x) => x.ms === 260).length;
    };
    h.kept = 7; // the ring came with 7 pulses
    expect([swells(7), swells(8)]).toEqual([0, 1]);
    h.reduce = true;
    expect(swells(8)).toBe(0);
  });

  it('is for the eye only: no touch and no screen reader', () => {
    const parts = [
      <GuideRing key="1" radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(9)} beats={0} />,
      <GuideArrow key="2" radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} />,
      <GuideSpot key="3" width={390} height={400} kind="stage" turn={turnOf(0)} distanceM={sv(50)} />,
      <GuideLandmarks key="4" width={390} radius={150} stages={[]} aim={AIM} turn={turnOf(0)} spread={sv(9)} />,
      <GuideArrival key="5" radius={150} walkedIn={false} />,
      <GuideDial key="6" radius={150} mark={{ kind: 'stage', name: 'Mesa' }} bearingDeg={20} />,
      <GuideEight key="7" radius={150} />,
      <GuideNear key="8" radius={150} errorM={30} />,
      <GuideSearch key="9" radius={150} mark={{ kind: 'peer', name: 'Maya' }} searching />,
      <GuidePerson key="10" radius={150} mark={{ kind: 'peer', name: 'Maya' }} />,
    ];
    for (const part of parts) expect(render(part)).toMatch(/^<div [^>]*data-hidden="no-hide-descendants none"/);
  });

  it('brings a place in from its own side at true scale, and an area by its outline', () => {
    const spot = render(<GuideSpot width={390} height={400} kind="meeting-point" turn={turnOf(30)} distanceM={sv(50)} />);
    expect(spot).toContain('"opacity":1,"transform":[{"rotate":"30deg"},{"translateY":-210}]');
    expect(spot).toContain('"width":129');
    const outline = [[[-10, 20], [10, 20], [10, 40]]] as const;
    const area = render(<GuideSpot width={390} height={400} kind="zone" turn={turnOf(0, 90)} distanceM={sv(20)} outline={outline} />);
    expect(area).toContain('"rotate":"-90deg"');
    expect(drawings(area, 'path')[0]!.d).toBe('M-42 -84L42 -84L42 -168Z');
    expect(render(<GuideSpot width={390} height={400} kind="zone" turn={turnOf(0)} distanceM={sv(20)} />)).toBe('');
    expect(render(<GuideSpot width={390} height={400} kind="stage" turn={turnOf(NaN)} distanceM={sv(NaN)} />)).not.toContain('NaN');
  });

  it('keeps a stage name inside the screen', () => {
    const at = (width: number) => {
      const stages = [{ id: 's', name: 'Mesa', bearingDeg: 90 }];
      const html = render(<GuideLandmarks width={width} radius={150} stages={stages} aim={AIM} turn={turnOf(-90)} spread={sv(9)} />);
      return Number(/"translateX":([\d.]+)/.exec(html)![1]);
    };
    expect(at(700)).toBe(152);
    expect(at(320)).toBe((320 - 74) / 2 - 3);
  });
});

describe('arrival', () => {
  it('starts as the arrow in its ring and ends as the flag in the ground', () => {
    const start = arrivalFrame(0, 150);
    expect(start).toMatchObject({ k: 0, x: 0, scale: 1, lean: 1, ground: { cx: 0, cy: 0, rx: 150, ry: 150 }, shadow: 0 });
    expect(start.y).toBeCloseTo(0);
    const lifted = arrivalFrame(340, 150);
    expect(lifted).toMatchObject({ k: 1, y: -34, lean: 0 });
    for (const ms of [LAND_MS, LAND_MS + durationCelebration.gust]) expect(arrivalFrame(ms, 150).y).toBeCloseTo(0);
    expect(arrivalFrame(LAND_MS, 150).ground.g).toBe(1);
  });

  it('sends one ripple, and only after the flag stands', () => {
    expect([0, 340, LAND_MS].map((ms) => arrivalFrame(ms, 150).ripple.alpha)).toEqual([0, 0, 0]);
    expect(arrivalFrame(LAND_MS + 60, 150).ripple.alpha).toBeGreaterThan(0.5);
    expect(arrivalFrame(LAND_MS + 620, 150).ripple.alpha).toBe(0);
  });

  it('reports the landing one time, when the flag stands and not before', () => {
    const onLand = vi.fn();
    mount(<GuideArrival radius={150} walkedIn filled fromDeg={8} onLand={onLand} />);
    expect(h.timings[0]).toMatchObject({ to: LAND_MS, ms: LAND_MS });
    expect(onLand).not.toHaveBeenCalled();
    h.timings[0]!.done!(true);
    expect(onLand).toHaveBeenCalledTimes(1);
  });

  it('reports nothing when the guide ends before the flag stands', () => {
    const onLand = vi.fn();
    const { unmount } = mount(<GuideArrival radius={150} walkedIn onLand={onLand} />);
    unmount();
    expect(h.cancelAnimation).toHaveBeenCalled();
    h.timings[0]!.done!(false);
    expect(onLand).not.toHaveBeenCalled();
  });

  it('with Reduce Motion the flag stands at once and the pulse stays', () => {
    h.reduce = true;
    const onLand = vi.fn();
    const { html } = mount(<GuideArrival radius={150} walkedIn filled onLand={onLand} />);
    expect(drawings(html, 'path').map((p) => p.d)).toEqual([FESTIE_MARK_PATH]);
    expect(h.timings).toEqual([]);
    expect(onLand).toHaveBeenCalledTimes(1);
  });

  it('a guide that starts on the spot shows the flag without a fold and without a pulse', () => {
    const onLand = vi.fn();
    const { html } = mount(<GuideArrival radius={150} walkedIn={false} fromDeg={NaN} onLand={onLand} />);
    expect(drawings(html, 'path').map((p) => p.d)).toEqual([FESTIE_MARK_PATH]);
    expect(html).not.toContain('NaN');
    expect([h.timings.length, onLand.mock.calls.length]).toEqual([0, 0]);
  });
});

describe('the pictures', () => {
  const MAYA: GuideMark = { kind: 'peer', name: 'Maya Ortiz' };
  const letters = (html: string) => [...html.matchAll(/<text [^>]*>([^<]*)</g)].map((m) => m[1]);

  it('the dial has four letters and the place, and never an arrow', () => {
    const html = render(<GuideDial radius={150} mark={MAYA} bearingDeg={90} />);
    expect(letters(html)).toEqual(['N', 'E', 'S', 'W', 'MO']);
    expect(html).not.toContain(ARROW_PATH);
    expect(html).toMatch(/translate\(99 -?[\d.e-]+\)/);
    const unknown = render(<GuideDial radius={150} mark={MAYA} bearingDeg={NaN} />);
    expect(letters(unknown)).toEqual(['N', 'E', 'S', 'W']);
    expect(unknown).not.toContain('NaN');
  });

  it('a person has initials, an SOS has "!" in coral, and nobody gets a flag', () => {
    const maya = render(<GuidePerson radius={150} mark={MAYA} />);
    const sos = render(<GuidePerson radius={150} mark={{ kind: 'sos', name: 'Theo' }} />);
    expect([letters(maya), letters(sos)]).toEqual([['MO'], ['!']]);
    expect(drawings(maya, 'circle')[0]).toMatchObject({ stroke: colors.accent.aqua, strokeWidth: 7 });
    expect(drawings(sos, 'circle')[0]).toMatchObject({ stroke: colors.accent.coral });
    expect(maya + sos).not.toContain(FESTIE_MARK_PATH);
  });

  it('a lost target is empty and dotted, so the shape says it too', () => {
    const [ring, disc] = drawings(render(<GuidePerson radius={150} mark={MAYA} lost />), 'circle');
    expect(ring!.strokeDasharray).toHaveLength(2);
    expect(disc).toMatchObject({ fill: colors.bg.primary, strokeDasharray: [4, 3] });
  });

  it('keeps the drawing on a stage colour readable, and draws a place type it does not know', () => {
    const ink = (mark: GuideMark) => drawings(render(<GuidePerson radius={150} mark={mark} />), 'g')[0]!.stroke;
    expect(ink({ kind: 'stage', name: 'A', color: '#ff9a4d' })).toBe(colors.text.onLightAccent);
    expect(ink({ kind: 'stage', name: 'B', color: '#1a0033' })).toBe(colors.text.onAccent);
    expect(ink({ kind: 'stage', name: 'C' })).toBe(colors.text.onLightAccent);
    expect(ink({ kind: 'amenity', name: 'Odd', amenityType: 'laser' as never })).toBe(colors.text.onLightAccent);
  });

  it('the circle is as wide as the error, within what the screen has room for', () => {
    const r = (errorM: number) => drawings(render(<GuideNear radius={150} errorM={errorM} />), 'circle')[0]!.r;
    expect([5, 30, 90, NaN].map(r)).toEqual([74, 126, 150, 150]);
  });

  it('nothing runs for ever: the search ends at 20 s and the figure 8 after three rounds', () => {
    const clocks = (element: ReactElement) => {
      Object.assign(h, { effects: [], timings: [] });
      mount(element);
      return h.timings.map((x) => x.ms).filter((ms) => ms > 1000);
    };
    const mark: GuideMark = { kind: 'zone', name: 'Vendors' };
    expect(clocks(<GuideSearch radius={150} mark={mark} searching />)).toEqual([20_000]);
    expect(clocks(<GuideSearch radius={150} mark={mark} searching={false} />)).toEqual([]);
    expect(clocks(<GuideEight radius={150} />)).toEqual([7800]);
    h.reduce = true;
    expect(clocks(<GuideSearch radius={150} mark={mark} searching />)).toEqual([]);
    expect(clocks(<GuideEight radius={150} />)).toEqual([]);
    expect(eightAt(1, 100)[0]).toBeCloseTo(eightAt(0, 100)[0]);
  });
});
