// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactElement, type ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { FESTIE_MARK_PATH } from '@festie/shared/brand';
import { ARROW_PATH, ARROW_ROUND, foldFrame } from '@festie/shared/brand/arrowFlag';
import { colors, colorsDaylight, duration, durationCelebration } from '@festie/shared/tokens';
import { shadeForDaylight } from '@festie/shared/utils';
import { settle } from '@festie/shared/utils/guide';
import GuideRing, {
  ARROW_OF_RING,
  GuideLandmarks,
  GuideLayer,
  GuideSpot,
  discFills,
  fanPath,
  guideRingRadius,
  landmarkAlphas,
  spotAlpha,
  turnAlpha,
  turnSide,
  turnSize,
  useGuideTurn,
  wrap180,
  type GuideAim,
  type GuideLandmark,
  type GuideTurn,
  type LabelRoom,
} from '../components/guide/GuideRing';
import GuideArrow from '../components/guide/GuideArrow';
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
  fontScale: 1,
  effects: [] as (() => void | (() => void))[],
  /** The effects React would run after the last render: all of the first one, then those with a changed input. */
  due: [] as (() => void | (() => void))[],
  deps: [] as (unknown[] | undefined)[],
  layouts: [] as ((e: object) => void)[],
  timings: [] as Timing[],
  /** Every shared value at the moment an animation starts, one entry for each of the timings. */
  starts: [] as unknown[][],
  reactions: [] as (() => void)[],
  shared: [] as { value: unknown }[],
  states: [] as unknown[],
  /** Set by again(): the next useSharedValue, useState and useEffect of the render before. Undefined: a first render. */
  next: undefined as { shared: number; state: number; effect: number } | undefined,
  /** The value an animation has while it runs. Undefined: it is at its end at once. */
  running: undefined as number | undefined,
  /** What useState kept from an earlier render. */
  kept: undefined as unknown,
  cancelAnimation: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    h.effects.push(fn);
    const at = h.next ? h.next.effect++ : h.deps.length;
    const was = h.deps[at];
    h.deps[at] = deps;
    if (!was || !deps || deps.some((dep, i) => !Object.is(dep, was[i]))) h.due.push(fn);
  },
  useEffectEvent: (fn: unknown) => fn,
  useState: (first: unknown) => {
    if (h.next) return [h.states[h.next.state++], vi.fn()];
    h.states.push(first);
    return [h.kept ?? first, vi.fn()];
  },
}));

type Props = Record<string, unknown> & { children?: ReactNode };
const flat = (style: unknown): object => Object.assign({}, ...[style].flat(5).filter(Boolean));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: (s: object) => s },
  useWindowDimensions: () => ({ fontScale: h.fontScale }),
  View: ({ style, children, accessibilityElementsHidden, importantForAccessibility, pointerEvents }: Props) => (
    <div data-style={JSON.stringify(flat(style))} data-hidden={accessibilityElementsHidden ? `${importantForAccessibility} ${pointerEvents}` : undefined}>
      {children}
    </div>
  ),
  Text: ({ style, children, numberOfLines, maxFontSizeMultiplier }: Props) => (
    <span data-text={JSON.stringify({ ...flat(style), numberOfLines, maxFontSizeMultiplier })}>{children}</span>
  ),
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
    View: ({ style, children, onLayout }: Props) => {
      if (onLayout) h.layouts.push(onLayout as (e: object) => void);
      return <div data-style={JSON.stringify(flat(style))}>{children}</div>;
    },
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
    if (h.next) return h.shared[h.next.shared++];
    const made = { value, set: (next: unknown) => void (made.value = next) };
    h.shared.push(made);
    return made;
  },
  withSequence: (...steps: unknown[]) => steps[0],
  withTiming: (to: number, config: { duration: number; reduceMotion?: string }, done?: Timing['done']) => {
    h.timings.push({ to, ms: config.duration, reduceMotion: config.reduceMotion, done });
    h.starts.push(h.shared.map((shared) => shared.value));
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
  h.due = [];
  return { html, unmount: () => cleanups.forEach((clean) => clean?.()) };
}
/** The next render of the only element of a test: it keeps its state and its shared values, as in the app. */
function again(element: ReactElement): string {
  h.next = { shared: 0, state: 0, effect: 0 };
  const html = render(element);
  h.next = undefined;
  return html;
}
/** The look after a render, once the effects it started are at their end. */
function settled(element: ReactElement): string {
  again(element);
  h.due.splice(0).forEach((run) => run());
  return again(element);
}
interface Look {
  [key: string]: unknown;
  opacity?: number;
  transform?: Record<string, number | string>[];
}
/** The style of every view, from the outside in. */
const looks = (html: string): Look[] => [...html.matchAll(/data-style="(\{.*?\})"[ >]/g)].map((m) => JSON.parse(m[1]!) as Look);
/** Every number of a path, in its order. */
const numbers = (d: unknown): number[] => (String(d).match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
/** Degrees from the top, clockwise, and the way from the middle. */
const onRing = (x: number, y: number) => ({ deg: Math.round((Math.atan2(x, -y) * 1800) / Math.PI) / 10, r: Math.round(Math.hypot(x, y) * 10) / 10 });
const drawings = (html: string, tag: string): Record<string, unknown>[] =>
  [...html.matchAll(new RegExp(`<${tag} data-p='?"(\\{.*?\\})"[ >]`, 'g'))].map((m) => JSON.parse(m[1]!) as Record<string, unknown>);

/** Forgets every render, so one test can mount more than one thing. */
const fresh = () => Object.assign(h, { effects: [], due: [], deps: [], layouts: [], timings: [], starts: [], reactions: [], shared: [], states: [], next: undefined });

beforeEach(() => {
  fresh();
  Object.assign(h, { theme: 'stage', reduce: false, fontScale: 1, running: undefined, kept: undefined });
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

  it('takes the side from the direction at once, and keeps it only in the slack behind the user', () => {
    expect([-100, -1, 0, 100, 180, -180, NaN].map((off) => turnSide(off, 0))).toEqual([-1, -1, 1, 1, 1, -1, 1]);
    expect([-172, -174, 174, NaN].map((off) => turnSide(off, 1))).toEqual([-1, 1, 1, 1]);
    expect([172, 174, -174, NaN].map((off) => turnSide(off, -1))).toEqual([1, -1, -1, -1]);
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
  const ROOM: LabelRoom = { radius: 157, screen: 390, width: 96, height: 28 };
  it('shows three names at most, the first in the list first, and never two close together', () => {
    expect(landmarkAlphas([60, 90, 130, 170, 210, 250], 0, 0, clear, 0, ROOM)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(landmarkAlphas([60, 80, 130], 0, 0, clear, 0, ROOM)).toEqual([1, 0, 1]);
    expect(landmarkAlphas([170, -170], 0, 0, clear, 0, ROOM)).toEqual([1, 0]);
  });

  it('keeps the gap, the tip of the arrow and the fan clear', () => {
    expect(landmarkAlphas([31, -31, 0], 0, 180, clear, 0, ROOM)).toEqual([0, 0, 0]);
    expect(landmarkAlphas([90], 0, 100, clear, 0, ROOM)).toEqual([0]);
    expect(landmarkAlphas([90], 0, 40, clear, 0, ROOM)).toEqual([1]);
    expect(landmarkAlphas([90], 0, 40, clear, 40, ROOM)).toEqual([0]);
  });

  it('fades a name at the border, turns with the phone and shows none without a direction', () => {
    expect(landmarkAlphas([34], 0, 180, clear, 0, ROOM)).toEqual([0.5]);
    expect(landmarkAlphas([10], 280, 0, clear, 0, ROOM)).toEqual([1]);
    expect(landmarkAlphas([90], NaN, NaN, clear, 0, ROOM)).toEqual([0]);
    expect(landmarkAlphas([NaN], 0, 0, clear, 0, ROOM)).toEqual([0]);
  });

  it('compares the boxes: 30 degrees are enough beside the ring and too few below it', () => {
    expect(landmarkAlphas([75, 105], 0, 0, clear, 0, ROOM)).toEqual([1, 1]);
    expect(landmarkAlphas([165, 195], 0, 0, clear, 0, ROOM)).toEqual([1, 0]);
    // The edge of a narrow screen pushes two names together.
    expect(landmarkAlphas([150, 210], 0, 0, clear, 0, ROOM)).toEqual([1, 1]);
    expect(landmarkAlphas([150, 210], 0, 0, clear, 0, { ...ROOM, screen: 180 })).toEqual([1, 0]);
    // 3 dp between the two boxes: half way to gone.
    const half = (Math.asin((96 + 3) / 2 / 159) * 180) / Math.PI;
    const [first, second] = landmarkAlphas([180 - half, 180 + half], 0, 0, clear, 0, ROOM);
    expect(first).toBe(1);
    expect(second).toBeCloseTo(0.5);
  });

  it('hides a name under the arrow, and gives its place to the next stage', () => {
    // The tail of an arrow at 75 degrees lies over a long name at -90.
    expect(landmarkAlphas([-90, 0, 160, -150, -40], 0, 75, clear, 0, ROOM)).toEqual([1, 0, 1, 1, 0]);
    expect(landmarkAlphas([-90, 0, 160, -150, -40], 0, 75, clear, 0, ROOM, 75)).toEqual([0, 0, 1, 1, 1]);
  });

  it('keeps the names beside the slanted sides of the head', () => {
    // The arrow points behind the user. Both names are 39 dp from its head, but inside the square round it.
    expect(landmarkAlphas([130, -130], 0, 180, clear, 0, ROOM, 180)).toEqual([1, 1]);
  });

  it('fades a name over the last 6 dp to the arrow', () => {
    // Right behind the user: the two tail corners of the arrow stand level above the name.
    const tail = ((484 - 256 + ARROW_ROUND / 2) / 256) * ARROW_OF_RING * 157;
    const at = (gap: number) => landmarkAlphas([180], 0, 0, clear, 0, { ...ROOM, height: 2 * (159 - tail - gap + 6) }, 0)[0];
    expect([at(9), at(3), at(-1)]).toEqual([1, expect.closeTo(0.5), 0]);
  });

  it('on a small ring the names move out in their own direction, so the arrow turns past them', () => {
    let shown = 0;
    for (const screen of [320, 390]) {
      for (let at = -180; at < 180; at += 10) {
        for (let off = -180; off < 180; off += 10) {
          const small = { ...ROOM, screen, radius: 70 };
          const [free] = landmarkAlphas([at], 0, off, 55, 0, small);
          if (!free) continue;
          shown++;
          expect({ screen, at, off, shows: landmarkAlphas([at], 0, off, 55, 0, small, off)[0]! > 0 }).toEqual({ screen, at, off, shows: true });
        }
      }
    }
    expect(shown).toBeGreaterThan(500);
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

  it('follows the trust after the mount: solid, then an outline, then solid again', () => {
    const face = (aim: Partial<GuideAim>) => <GuideArrow radius={150} aim={{ ...AIM, ...aim }} turn={turnOf(60)} door={sv(14)} />;
    const layers = (html: string) => [...html.matchAll(/"opacity":([\d.]+)\}"><svg/g)].map((m) => Number(m[1]));
    mount(face({}));
    // It fades: the render alone changes nothing.
    expect(layers(again(face({ trust: 'rough' })))).toEqual([1, 0, 0]);
    h.due.splice(0).forEach((run) => run());
    expect(layers(again(face({ trust: 'rough' })))).toEqual([0, 0, 1]);
    expect(layers(settled(face({})))).toEqual([1, 0, 0]);
    expect(layers(settled(face({ onCourse: true })))).toEqual([1, 1, 0]);
    expect(layers(settled(face({ trust: 'rough', onCourse: true })))).toEqual([0, 0, 1]);
    expect(new Set(h.timings.map((x) => x.ms))).toEqual(new Set([duration.med]));
  });

  it('is the plain arrow, never the logo, in the colours of the theme', () => {
    const { paths } = arrow({});
    expect(paths.map((p) => p.d)).toEqual([ARROW_PATH, ARROW_PATH, ARROW_PATH]);
    expect(paths.map((p) => p.fill)).toEqual([colors.accent.aqua, colors.text.onLightAccent, colors.bg.primary]);
    expect(arrow({ sos: true }).paths.map((p) => p.fill)).toEqual([colors.accent.coral, colors.text.onAccent, colors.bg.primary]);
    h.theme = 'daylight';
    expect(arrow({}).paths.map((p) => p.fill)).toEqual([colorsDaylight.accent.aqua, colorsDaylight.text.onLightAccent, colorsDaylight.bg.primary]);
  });

  it('the outline of a rough arrow is a line in the colour of the arrow', () => {
    const line = (sos: boolean) => arrow({ trust: 'rough', sos }).paths[2]!;
    expect([line(false).stroke, line(true).stroke]).toEqual([colors.accent.aqua, colors.accent.coral]);
    // 4 dp or more on the smallest ring too: half of the line lies outside the shape.
    expect(line(false).strokeWidth as number).toBeGreaterThan(20);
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

  it('follows the trust and the course after the mount, and back', () => {
    const face = (aim: Partial<GuideAim>) => <GuideRing radius={150} aim={{ ...AIM, ...aim }} turn={turnOf(90)} door={sv(14)} spread={sv(40)} beats={0} />;
    const read = (html: string) => [disc(html), fan(html), arcAlpha(html), looks(html).find((look) => look.borderWidth === 7)!.opacity];
    expect(read(mount(face({})).html)).toEqual([0, 0, 1, 0]);
    expect(read(settled(face({ trust: 'rough' })))).toEqual([0, 1, 0, 0]);
    expect(read(settled(face({})))).toEqual([0, 0, 1, 0]);
    expect(read(settled(face({ onCourse: true })))).toEqual([1, 0, 0, 1]);
    expect(read(settled(face({ trust: 'rough', onCourse: true })))).toEqual([0, 1, 0, 1]);
    expect(read(settled(face({})))).toEqual([0, 0, 1, 0]);
  });

  it('draws the open ring with its two posts, and the arc from the gap to behind with a head that points on', () => {
    const [, open, posts, turning, head] = drawings(ring({}), 'path').map((p) => numbers(p.d));
    /** Start, way round and end of an arc path. */
    const read = ([x1, y1, , , , large, sweep, x2, y2]: number[]) => [onRing(x1!, y1!), { large, sweep }, onRing(x2!, y2!)];
    expect(read(open!)).toEqual([{ deg: 15, r: 150 }, { large: 1, sweep: 1 }, { deg: -15, r: 150 }]);
    expect(read(turning!)).toEqual([{ deg: 15, r: 150 }, { large: 0, sweep: 1 }, { deg: 180, r: 150 }]);
    expect([0, 2, 4, 6].map((i) => onRing(posts![i]!, posts![i + 1]!))).toEqual([{ deg: -15, r: 141 }, { deg: -15, r: 161 }, { deg: 15, r: 141 }, { deg: 15, r: 161 }]);
    const [tipX, tipY, outX, outY, inX, inY] = head!;
    expect([tipX, tipY]).toEqual([0, -150]);
    // Both corners lie behind the tip, one on each side of the line.
    expect([outX! < 0, inX! < 0]).toEqual([true, true]);
    expect([onRing(outX!, outY!).r, onRing(inX!, inY!).r]).toEqual([167, 133]);
  });

  it('the closed ring lies on the open one, and the turning arc has the colour of the text', () => {
    const html = ring({});
    // The line is 7 wide, so its middle is the radius of 150. The box round it is 344.
    expect(looks(html).find((look) => look.borderWidth === 7)).toMatchObject({ width: 307, height: 307, left: 18.5, top: 18.5, borderRadius: 153.5, borderColor: colors.text.primary });
    const [turning, head] = drawings(html, 'path').slice(3);
    expect([turning!.stroke, head!.fill]).toEqual([colors.text.primary, colors.text.primary]);
  });

  it('the fan turns with the arrow and rests with it inside the door', () => {
    const angle = (off: number) => looks(ring({ trust: 'rough' }, off)).find((look) => look.transform?.[0]?.rotate)!.transform![0]!.rotate;
    expect([90, -60, 5].map(angle)).toEqual(['90deg', '-60deg', '0deg']);
  });

  it('draws nothing that is not a number and points nowhere without a direction', () => {
    const html = ring({ trust: 'rough' }, NaN);
    expect(html).not.toContain('NaN');
    expect(fan(html)).toBe(0);
    expect(arcAlpha(ring({}, NaN))).toBe(0);
  });

  /** What the turning arc shows: the box that uncovers it, the arc turned back inside that box, and the head. */
  const arcOf = (html: string) => {
    const all = looks(html);
    const at = all.findIndex((look) => look.transform?.[0]?.scaleX !== undefined);
    const [whole, edge, half, back, head] = all.slice(at, at + 5);
    const angle = (look?: Look) => look?.transform?.[0]?.rotate;
    return { alpha: whole?.opacity, side: whole?.transform?.[0]?.scaleX, edge: angle(edge), half, back: angle(back), head: angle(head) };
  };
  const arcTo = (side: number, size: number) => ({ alpha: 1, side, edge: `${size - 8}deg`, back: `${8 - size}deg`, head: `${size}deg` });

  it.each([
    ['right', 100, 1, 100],
    ['far right', 135, 1, 135],
    ['left', -80, -1, 80],
    ['far left', -135, -1, 135],
    ['behind, by the left', -178, -1, 178],
    ['behind, by the right', 178, 1, 178],
  ])('the arc shows the way to turn on its first frame and after it: %s', (_, off, side, size) => {
    const element = <GuideRing radius={150} aim={AIM} turn={turnOf(off)} door={sv(14)} spread={sv(40)} beats={0} />;
    const first = arcOf(render(element));
    expect(first).toMatchObject(arcTo(side, size));
    // The box covers the half before its upper edge.
    expect(first.half).toMatchObject({ left: 0, width: '50%', overflow: 'hidden' });
    h.reactions.forEach((react) => react());
    expect(arcOf(again(element))).toMatchObject(arcTo(side, size));
  });

  it('the arc keeps its side while the hand sways behind, and changes it at once when the target is on the other side', () => {
    const turn = turnOf(-170);
    const element = <GuideRing radius={150} aim={AIM} turn={turn} door={sv(14)} spread={sv(40)} beats={0} />;
    render(element);
    h.reactions.forEach((react) => react());
    turn.off.value = 178;
    expect(arcOf(again(element))).toMatchObject(arcTo(-1, 182));
    turn.off.value = 135;
    expect(arcOf(again(element))).toMatchObject(arcTo(1, 135));
  });

  it('never mirrors for a language that reads from right to left', () => {
    expect(looks(render(<GuideLayer>{null}</GuideLayer>))[0]).toMatchObject({ direction: 'ltr' });
    expect(looks(ring({}))[0]).toMatchObject({ direction: 'ltr' });
  });

  it('is open at the top off course and closed on course, also with a rough direction', () => {
    const read = (aim: Partial<GuideAim>) => {
      const html = ring(aim);
      const gap = /"opacity":([\d.]+)\}"><svg [^>]*><path data-p="[^>]*"strokeOpacity":0.36/.exec(html)![1];
      return [Number(gap), looks(html).find((look) => look.borderWidth === 7)!.opacity];
    };
    expect(read({})).toEqual([1, 0]);
    expect(read({ onCourse: true })).toEqual([0, 1]);
    expect(read({ trust: 'rough' })).toEqual([1, 0]);
    expect(read({ trust: 'rough', onCourse: true })).toEqual([0, 1]);
  });

  it('the fan is as wide as the doubt, 80 degrees to each side at most', () => {
    const wide = (spread: number) =>
      drawings(render(<GuideRing radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(spread)} beats={0} />), 'path')[0]!.d;
    expect([26, 40, 120, NaN].map(wide)).toEqual([26, 40, 80, 80].map((half) => fanPath(150, half)));
  });

  it('coral is for an SOS alone, in every part. Your own dot stays aqua', () => {
    const you = /<circle data-p="\{"r":13,.*?\}">/g;
    const accents = (element: ReactElement) =>
      [...new Set(render(element).replace(you, '').match(/#[\da-f]{6}/gi))].filter((c) => c === colors.accent.coral || c === colors.accent.aqua);
    const parts = (sos: boolean) => [
      <GuideRing key="1" radius={150} aim={{ ...AIM, sos }} turn={turnOf(0)} door={sv(14)} spread={sv(9)} beats={0} />,
      <GuideSpot key="2" width={390} height={400} kind={sos ? 'sos' : 'peer'} turn={turnOf(0)} distanceM={sv(20)} />,
      <GuideNear key="3" radius={150} errorM={30} sos={sos} />,
      <GuideDial key="4" radius={150} mark={{ kind: sos ? 'sos' : 'peer', name: 'Theo' }} bearingDeg={20} />,
    ];
    expect(parts(true).map(accents)).toEqual(Array(4).fill([colors.accent.coral]));
    expect(parts(false).map(accents)).toEqual(Array(4).fill([colors.accent.aqua]));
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

  it('grows by a little in a pulse and comes back', () => {
    const face = (beats: number) => <GuideRing radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(9)} beats={beats} />;
    const scale = (html: string) => looks(html).find((look) => look.transform?.[0]?.scale)!.transform![0]!.scale;
    expect(scale(mount(face(0)).html)).toBe(1);
    const rest = h.shared.map((shared) => shared.value);
    h.running = 1; // the first frame of the pulse
    expect(scale(settled(face(1)))).toBeCloseTo(1.035);
    // The pulse runs from 1 back to 0: its value was set to 1 before the animation started.
    const from = h.starts[h.timings.findIndex((x) => x.ms === 260)]!;
    expect(from.filter((value, i) => !Object.is(value, rest[i]))).toEqual([1]);
    h.running = undefined;
    expect(scale(settled(face(2)))).toBe(1);
  });

  it('is for the eye only: no touch and no screen reader', () => {
    const parts = [
      <GuideRing key="1" radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(9)} beats={0} />,
      <GuideArrow key="2" radius={150} aim={AIM} turn={turnOf(0)} door={sv(14)} />,
      <GuideSpot key="3" width={390} height={400} kind="stage" turn={turnOf(0)} distanceM={sv(50)} />,
      <GuideLandmarks key="4" width={390} radius={150} stages={[]} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(9)} />,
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
      const html = render(<GuideLandmarks width={width} radius={150} stages={stages} aim={AIM} turn={turnOf(-90)} door={sv(14)} spread={sv(9)} />);
      return Number(/"translateX":([\d.]+)/.exec(html)![1]);
    };
    expect(at(700)).toBe(152);
    expect(at(320)).toBe((320 - 74) / 2 - 3);
  });

  it('lets a short name come closer to the edge once its real width is known', () => {
    const element = <GuideLandmarks width={320} radius={150} stages={[MESA]} aim={AIM} turn={turnOf(-90)} door={sv(14)} spread={sv(9)} />;
    render(element);
    h.layouts[0]!({ nativeEvent: { layout: { width: 50 } } });
    expect(label(again(element)).transform![0]!.translateX).toBe((320 - 50) / 2 - 3);
  });

  /** The boxes of the names that show, as wide as the longest name makes them. */
  const boxes = (stages: GuideLandmark[], screen: number, radius: number, heading: number, off = 0) => {
    fresh();
    const element = <GuideLandmarks width={screen} radius={radius} stages={stages} aim={AIM} turn={turnOf(off, heading)} door={sv(14)} spread={sv(9)} />;
    const first = render(element);
    const text = JSON.parse(/data-text="(\{.*?\})"/.exec(first)![1]!) as { maxWidth: number; lineHeight: number; maxFontSizeMultiplier: number };
    const { paddingHorizontal, paddingVertical, gap } = label(first) as Record<string, number>;
    const bar = looks(first).find((look) => look.alignSelf === 'stretch')!.width as number;
    const wide = text.maxWidth + bar + gap! + 2 * paddingHorizontal!;
    const high = text.lineHeight * Math.min(h.fontScale, text.maxFontSizeMultiplier) + 2 * paddingVertical!;
    h.layouts.forEach((onLayout) => onLayout({ nativeEvent: { layout: { width: wide } } }));
    return looks(again(element))
      .filter((look) => look.paddingHorizontal && look.opacity! > 0)
      .map(({ transform }) => ({ x: transform![0]!.translateX as number, y: transform![1]!.translateY as number, wide, high }));
  };
  const pair = (deg: number): GuideLandmark[] => [
    { id: 'a', name: 'Main Stage North', bearingDeg: 180 - deg / 2 },
    { id: 'b', name: 'The Orchard Stage', bearingDeg: 180 + deg / 2 },
  ];

  it.each([
    [390, 157, 1],
    [390, 157, 2],
    [320, 122, 1],
    [320, 101, 1],
    [320, 101, 2],
    [390, 70, 1],
    [390, 70, 2],
  ])('two long names never cover each other: %i wide, ring %i, text %i', (screen, radius, fontScale) => {
    h.fontScale = fontScale;
    // 30 degrees apart behind the user the second name goes. Far enough apart both stay.
    expect(boxes(pair(30), screen, radius, 0)).toHaveLength(1);
    expect(boxes(pair(120), screen, radius, 0)).toHaveLength(2);
    let both = 0;
    for (const deg of [26, 30, 40, 60]) {
      for (let heading = 0; heading < 360; heading += 10) {
        const [a, b] = boxes(pair(deg), screen, radius, heading);
        if (!a || !b) continue;
        both++;
        const covers = Math.abs(a.x - b.x) < a.wide && Math.abs(a.y - b.y) < a.high;
        expect({ deg, heading, covers }).toEqual({ deg, heading, covers: false });
      }
    }
    expect(both).toBeGreaterThan(20);
  });

  /** Points along the edge of the drawn arrow, 2 dp apart or less, and how far its round line goes past them. */
  const arrowEdge = (radius: number, deg: number) => {
    const scale = (radius * ARROW_OF_RING * 2) / 512;
    const [sin, cos] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
    const flatPath = numbers(ARROW_PATH).map((n) => (n - 256) * scale);
    const corners = Array.from({ length: flatPath.length / 2 }, (_, i) => [flatPath[2 * i]!, flatPath[2 * i + 1]!] as const);
    const points = corners.flatMap(([x1, y1], i) => {
      const [x2, y2] = corners[(i + 1) % corners.length]!;
      const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 2);
      return Array.from({ length: steps }, (_, n) => [x1 + ((x2 - x1) * n) / steps, y1 + ((y2 - y1) * n) / steps] as const);
    });
    return { line: (ARROW_ROUND / 2) * scale, points: points.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as const) };
  };
  /** The arrow lies over the bar or the text. The dark edge of 6 dp round them does not count. */
  const covered = (box: { x: number; y: number; wide: number; high: number }, { line, points }: ReturnType<typeof arrowEdge>) =>
    points.some(([x, y]) => Math.hypot(Math.max(0, Math.abs(x - box.x) - box.wide / 2 + 6), Math.max(0, Math.abs(y - box.y) - box.high / 2 + 6)) < line - 0.1);
  const LONG: GuideLandmark[] = [{ id: 'a', name: 'Main Stage North', bearingDeg: 0 }];

  it.each([
    [390, 157, 1],
    [390, 157, 2],
    [320, 122, 1],
    [320, 122, 2],
    [320, 101, 1],
    [320, 101, 2],
    [390, 70, 1],
    [390, 70, 2],
  ])('the arrow never lies over a name: %i wide, ring %i, text %i', (screen, radius, fontScale) => {
    h.fontScale = fontScale;
    let shown = 0;
    for (const off of [0, 5, 12, -12, 30, 45, 75, 100, 120, 150, 180, -45, -75, -120, -150]) {
      const arrow = arrowEdge(radius, settle(off, 14));
      for (let heading = 0; heading < 360; heading += 10) {
        for (const box of boxes(LONG, screen, radius, heading, off)) {
          shown++;
          expect({ off, heading, covered: covered(box, arrow) }).toEqual({ off, heading, covered: false });
        }
      }
    }
    expect(shown).toBeGreaterThan(150);
  });

  it.each([
    ['the tail', 75, 90],
    ['a corner of the head', 178, 90],
    ['the other corner of the head', 5, 270],
  ])('hides a long name while %s is over it', (_, off, heading) => {
    // Before this rule the same name stood here.
    expect(landmarkAlphas([0], heading, off, 33, 0, { radius: 157, screen: 390, width: 96, height: 28 })).toEqual([1]);
    for (const [screen, radius] of [[390, 157], [320, 122], [320, 101]] as const) {
      for (const fontScale of [1, 2]) {
        h.fontScale = fontScale;
        expect({ radius, fontScale, shown: boxes(LONG, screen, radius, heading, off).length }).toEqual({ radius, fontScale, shown: 0 });
      }
    }
  });

  it('a name without a direction is hidden and its place is still a number', () => {
    const html = names({}, turnOf(NaN, NaN));
    expect(label(html).opacity).toBe(0);
    expect(html).not.toMatch(/NaN|null/);
  });

  it('on a small ring a name stands further out, still in its true direction', () => {
    const [box] = boxes(LONG, 390, 70, 120);
    expect(onRing(box!.x, box!.y).deg).toBe(-120);
    // The inner end of the text lies inside the ring, so the name still belongs to it.
    expect(box!.x + box!.wide / 2 - 6).toBeGreaterThan(-70);
    expect(onRing(box!.x, box!.y).r).toBeGreaterThan(90);
  });

  it('the bar has the colour of the stage, darker in daylight', () => {
    const bar = () => looks(render(<GuideLandmarks width={390} radius={150} stages={[{ ...MESA, color: '#ffd23a' }]} aim={AIM} turn={turnOf(0)} door={sv(14)} spread={sv(9)} />)).find((look) => look.alignSelf === 'stretch')!.backgroundColor;
    expect(bar()).toBe('#ffd23a');
    h.theme = 'daylight';
    expect(bar()).toBe(shadeForDaylight('#ffd23a'));
    expect(bar()).not.toBe('#ffd23a');
  });

  const MESA = { id: 's', name: 'Mesa', bearingDeg: 90 };
  const names = (aim: Partial<GuideAim>, turn: GuideTurn) =>
    render(<GuideLandmarks width={700} radius={150} stages={[MESA]} aim={{ ...AIM, ...aim }} turn={turn} door={sv(14)} spread={sv(40)} />);
  const label = (html: string) => looks(html).find((look) => look.paddingHorizontal)!;

  it('a stage name stands at its true direction from the top of the phone', () => {
    const [x, y] = label(names({}, turnOf(-150, 30))).transform!;
    expect(x!.translateX).toBeCloseTo(152 * Math.sin(Math.PI / 3));
    expect(y!.translateY).toBeCloseTo(-76);
  });

  it('the names leave on course, and stay out of the fan of a rough direction', () => {
    const all = (aim: Partial<GuideAim>) => looks(names(aim, turnOf(0)))[1]!.opacity;
    expect([all({}), all({ onCourse: true })]).toEqual([1, 0]);
    expect(label(names({}, turnOf(40))).opacity).toBe(1);
    expect(label(names({ trust: 'rough' }, turnOf(40))).opacity).toBe(0);
  });

  /** Draws the next frame with these stages and this heading, and says how strongly each name shows. */
  const face = (stages: GuideLandmark[], target: number) => {
    fresh();
    const turn = turnOf(target);
    const draw = (now: GuideLandmark[]) => <GuideLandmarks width={390} radius={157} stages={now} aim={AIM} turn={turn} door={sv(14)} spread={sv(9)} />;
    render(draw(stages));
    return (heading: number, now = stages) => {
      Object.assign(turn.heading, { value: heading });
      Object.assign(turn.off, { value: wrap180(target - heading) });
      h.reactions = [];
      const html = again(draw(now));
      h.reactions.forEach((react) => react());
      return looks(html).filter((look) => look.paddingHorizontal).map((look) => look.opacity!);
    };
  };
  const jumps = (a: number[], b: number[]) => a.some((alpha, i) => Math.abs(alpha - b[i]!) > 0.5);

  it('no name blinks while the hand shakes, wherever the phone points', () => {
    const frame = face([20, 95, 150, 215, 300].map((bearingDeg, i) => ({ id: `s${i}`, name: `Stage ${i}`, bearingDeg })), 60);
    const blinks: number[] = [];
    let shown = 0;
    for (let heading = 0; heading < 360; heading += 2.5) {
      // The first shake can bring a name or take one away. After it the names stand still.
      const [, , , a, b] = [0.25, -0.25, 0.25, -0.25, 0.25].map((shake) => frame(heading + shake));
      if (jumps(a!, b!)) blinks.push(heading);
      shown += b!.filter((alpha) => alpha > 0.5).length;
    }
    expect(blinks).toEqual([]);
    // Two names or so at each heading.
    expect(shown / 144).toBeGreaterThan(1.5);
  });

  it('the name that shows stays when each new position makes another stage the closest', () => {
    const [near, far] = [{ id: 'a', name: 'Mesa', bearingDeg: 170 }, { id: 'b', name: 'Hollow', bearingDeg: 185 }];
    const frame = face([near, far], 60);
    expect(frame(0)).toEqual([1, 0]);
    expect(frame(0, [far, near])).toEqual([0, 1]);
    expect(frame(0, [near, far])).toEqual([1, 0]);
    // A stage that is gone keeps no place.
    expect(frame(0, [far])).toEqual([1]);
  });

  it('a new name beside one that shows is the one that fades, in each frame', () => {
    // 3 dp between the two boxes: half way to gone.
    const half = (Math.asin((96 + 3) / 2 / 159) * 180) / Math.PI;
    const [first, second] = [{ id: 'a', name: 'Mesa', bearingDeg: 180 - half }, { id: 'b', name: 'Hollow', bearingDeg: 180 + half }];
    // At first its direction is in the gap at the top, where no name stands.
    const frame = face([{ ...first, bearingDeg: 0 }, second], 0);
    expect(frame(0)).toEqual([0, 1]);
    for (let i = 0; i < 4; i++) expect(frame(0, [first, second])).toEqual([expect.closeTo(0.5), 1]);
  });

  it('a stage name stays on one line and grows with large text up to 1.2, with the room for it', () => {
    const text = () => JSON.parse(/data-text="(\{.*?\})">Mesa/.exec(names({}, turnOf(0)))![1]!) as object;
    expect(text()).toMatchObject({ numberOfLines: 1, maxFontSizeMultiplier: 1.2, maxWidth: 74 });
    h.fontScale = 2;
    expect(text()).toMatchObject({ maxWidth: 74 * 1.2 });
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

  /** The arrival `ms` after its start, in a new render with these props. */
  const at = (ms: number, props: Partial<Parameters<typeof GuideArrival>[0]> = {}) => {
    h.shared[0]!.value = ms;
    const html = again(<GuideArrival radius={150} walkedIn filled fromDeg={100} {...props} />);
    const [flag, dark] = drawings(html, 'path');
    return { html, flag: flag!, dark, disc: drawings(html, 'ellipse')[0]!.fillOpacity, turn: looks(html)[1]!.transform![2]!.rotate };
  };

  it('starts as the very arrow that was there, folds, stands still, waves one time and rests', () => {
    mount(<GuideArrival radius={150} walkedIn filled fromDeg={100} />);
    const ink = colors.text.onLightAccent;
    expect(at(0)).toMatchObject({ turn: '100deg', disc: 1, flag: { d: foldFrame(0) }, dark: { d: foldFrame(0), fill: ink, opacity: 1 } });
    expect(at(170)).toMatchObject({ turn: '50deg', flag: { d: foldFrame(0.5) }, dark: { d: foldFrame(0.5) } });
    for (const ms of [340, 430, LAND_MS]) expect(at(ms)).toMatchObject({ turn: '0deg', flag: { d: FESTIE_MARK_PATH, strokeWidth: 0 } });
    expect(h.timings[1]).toMatchObject({ to: LAND_MS + durationCelebration.gust, ms: durationCelebration.gust });
    const waving = at(LAND_MS + 400);
    expect(waving.flag.d).not.toBe(FESTIE_MARK_PATH);
    expect(waving.html).not.toMatch(/NaN|null/);
    expect(waving.dark!.opacity).toBe(0);
    expect(at(LAND_MS + durationCelebration.gust).flag.d).toBe(FESTIE_MARK_PATH);
    expect(arrivalFrame(340, 150).scale).toBeCloseTo(225 / 258);
    expect(arrivalFrame(340, 168).scale).toBeCloseTo(230 / (168 * ARROW_OF_RING * 2));
  });

  it('lifts the flag while it folds and sets it down', () => {
    mount(<GuideArrival radius={150} walkedIn filled fromDeg={100} />);
    const place = (ms: number) => {
      const [x, y] = looks(at(ms).html)[1]!.transform!;
      return [x!.translateX, y!.translateY];
    };
    expect(place(0)).toEqual([0, 0]);
    expect(place(340)).toEqual([expect.closeTo(225 * 0.07), -34]);
    expect(place(LAND_MS)).toEqual([expect.closeTo(225 * 0.07), expect.closeTo(0)]);
  });

  it('starts without a dark arrow and with an empty disc when the disc was not full', () => {
    mount(<GuideArrival radius={150} walkedIn />);
    expect(at(0)).toMatchObject({ disc: 0, dark: undefined });
    Object.assign(h, { theme: 'daylight', shared: [], states: [] });
    mount(<GuideArrival radius={150} walkedIn filled />);
    expect(at(0).disc).toBe(0.9);
  });

  it('keeps what it started with, so live values cannot make the fold jump or lose the pulse', () => {
    const onLand = vi.fn();
    mount(<GuideArrival radius={150} walkedIn filled fromDeg={100} onLand={onLand} />);
    const later = { walkedIn: false, filled: false, fromDeg: -20, onLand };
    expect(at(170, later).html).toBe(at(170).html);
    Object.assign(h, { effects: [], timings: [] });
    at(170, later);
    h.effects.forEach((run) => run());
    h.timings[0]!.done!(true);
    expect(onLand).toHaveBeenCalledTimes(1);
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

  it('the letters of the dial stand north up, with east on the right', () => {
    const places = drawings(render(<GuideDial radius={150} mark={MAYA} bearingDeg={NaN} />), 'g').map((g) =>
      /translate\((\S+) (\S+)\)/.exec(String(g.transform))!.slice(1).map((n) => Math.round(Number(n)) + 0),
    );
    expect(places).toEqual([[0, -150], [150, 0], [0, 150], [-150, 0]]);
  });

  it('the dotted line of the dial goes from you to the place', () => {
    const [line] = drawings(render(<GuideDial radius={150} mark={MAYA} bearingDeg={-160} />), 'path');
    const [x1, y1, x2, y2] = numbers(line!.d);
    expect([onRing(x1!, y1!), onRing(x2!, y2!)]).toEqual([{ deg: -160, r: 26 }, { deg: -160, r: 99 }]);
  });

  it.each([
    ['dial', <GuideDial key="1" radius={150} mark={MAYA} bearingDeg={90} />],
    ['figure 8', <GuideEight key="2" radius={150} />],
    ['circle', <GuideNear key="3" radius={150} errorM={30} />],
    ['search', <GuideSearch key="4" radius={150} mark={MAYA} searching />],
    ['person', <GuidePerson key="5" radius={150} mark={MAYA} />],
  ])('appears after the mount: %s', (_, element) => {
    const read = (html: string) => {
      const { opacity, transform } = looks(html)[1]!;
      return [opacity, transform![0]!.scale];
    };
    expect(read(mount(element).html)[0]).toBe(0);
    expect(read(again(element))).toEqual([1, 1]);
  });

  it('the clock turns the search piece and moves the phone on the figure 8', () => {
    const moving = (html: string) => looks(html).slice(2).find((look) => look.transform)!.transform!;
    const search = <GuideSearch radius={150} mark={MAYA} searching />;
    h.running = 840;
    expect(moving(mount(search).html)).toEqual([{ rotate: '0rad' }]);
    expect(moving(again(search))).toEqual([{ rotate: '2rad' }]);
    fresh();
    h.running = 650; // a quarter of a round
    const eight = <GuideEight radius={150} />;
    expect(moving(mount(eight).html)[0]).toEqual({ translateX: 0 });
    expect(moving(again(eight))[0]).toEqual({ translateX: 108 });
  });

  it('the clock stops when the picture goes', () => {
    const { unmount } = mount(<GuideSearch radius={150} mark={MAYA} searching />);
    expect(h.cancelAnimation).not.toHaveBeenCalled();
    unmount();
    expect(h.cancelAnimation).toHaveBeenCalledTimes(1);
  });

  it('grows in one time, and only fades in with Reduce Motion', () => {
    const scale = (element: ReactElement) => looks(render(element)).find((look) => look.transform)!.transform![0]!.scale;
    const pictures = [<GuidePerson key="1" radius={150} mark={MAYA} />, <GuideNear key="2" radius={150} errorM={30} />];
    expect(pictures.map(scale)).toEqual([0.86, 0.8]);
    h.reduce = true;
    expect(pictures.map(scale)).toEqual([1, 1]);
  });

  it('a piece of the ring goes round only while the phone looks for you', () => {
    const pieces = (searching: boolean) => drawings(render(<GuideSearch radius={150} mark={MAYA} searching={searching} />), 'path').length;
    expect([pieces(true), pieces(false)]).toEqual([1, 0]);
  });

  it('a person has initials, an SOS has "!" in coral, and nobody gets a flag', () => {
    const maya = render(<GuidePerson radius={150} mark={MAYA} />);
    const sos = render(<GuidePerson radius={150} mark={{ kind: 'sos', name: 'Theo' }} />);
    expect([letters(maya), letters(sos)]).toEqual([['MO'], ['!']]);
    expect(drawings(maya, 'circle')[0]).toMatchObject({ stroke: colors.accent.aqua, strokeWidth: 7 });
    expect(drawings(sos, 'circle')[0]).toMatchObject({ stroke: colors.accent.coral });
    expect(drawings(sos, 'circle').slice(1).map((c) => c.fill)).toEqual([colors.accent.coral, colors.bg.primary, colors.accent.coralStrong]);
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
