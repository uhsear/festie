import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { ARRIVE_M, settle, type GuideKind, type Trust } from '@festie/shared/utils/guide';
import { shadeForDaylight } from '@festie/shared/utils';
import { ARROW_PATH, ARROW_ROUND } from '@festie/shared/brand/arrowFlag';
import { duration, easing } from '@festie/shared/tokens';
import { makeStyles, tokensForTheme, typeStyle, useTokens, type Tokens } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { safeStageColor } from '../../lib/stageColor';

/*
 * The arrow face, back to front: GuideSpot, GuideRing, GuideLandmarks, GuideArrow. Each one fills its parent and draws
 * round the middle of it, so the parent is the free space above the panel, with `overflow: 'hidden'`.
 * What follows the hand only turns, moves and fades on the UI thread. The drawings themselves stay as they are.
 */

const RAD = Math.PI / 180;
/** Half of the gap at the top of the ring. It means "straight ahead". */
const GAP_DEG = 15;
/** Free room round the ring for its posts and the head of the turning arc. */
const RING_ROOM = 22;
/** From the middle of the ring to the tip of the arrow, as a part of the ring. */
export const ARROW_OF_RING = 0.86;
/** The place comes in at true scale: this many dp for a metre. */
export const DP_PER_M = 4.2;
/** From this far outside the "here" circle the place begins to show. Give GuideSpot an `outline` from here on. */
export const SPOT_FROM_M = 95;

export const easeOut = Easing.bezier(...easing.out.bezier);

/** The ring for a free space. The floor keeps the arrow at 120 dp, also where the panel takes almost everything. */
export function guideRingRadius(width: number, freeHeight: number): number {
  return Math.max(70, Math.min(width / 2 - 38, freeHeight / 2 - 24, 168));
}

/** What the phone knows about the direction. Without any direction (trust "none") show a picture of GuidePictures. */
export interface GuideAim {
  trust: Exclude<Trust, 'none'>;
  onCourse: boolean;
  /** Low power: the disc stays empty, because a full bright disc costs the most. */
  lowPower: boolean;
  sos: boolean;
}

/** The whole disc fills only when the direction is sure. */
export const discFills = (aim: GuideAim): boolean => aim.onCourse && aim.trust === 'sure' && !aim.lowPower;

/** The colour of the arrow and the ink on top of it. Coral belongs to an SOS alone. */
export function guideColors(t: Tokens, sos: boolean): { tint: string; ink: string } {
  return sos
    ? { tint: t.colors.accent.coral, ink: t.colors.text.onAccent }
    : { tint: t.colors.accent.aqua, ink: t.colors.text.onLightAccent };
}

/** Degrees into [-180, 180). NaN stays NaN: no direction. */
export function wrap180(deg: number): number {
  'worklet';
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

export function polar(deg: number, r: number): [x: number, y: number] {
  'worklet';
  return [Math.sin(deg * RAD) * r, -Math.cos(deg * RAD) * r];
}

const arc = (r: number, from: number, to: number): string => {
  const [x1, y1] = polar(from, r);
  const [x2, y2] = polar(to, r);
  return `M${x1} ${y1}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
};

/** Fades between off and on. It starts where it is, so nothing fades in on the first frame. */
export function useFade(on: boolean): SharedValue<number> {
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    v.value = withTiming(on ? 1 : 0, { duration: duration.med, easing: easeOut });
  }, [on, v]);
  return v;
}

/** Where the arrow face points. Both are degrees and both are NaN while there is no direction. */
export interface GuideTurn {
  /** From the top of the phone to the target, clockwise, in [-180, 180). */
  off: SharedValue<number>;
  /** From true north to the top of the phone. */
  heading: SharedValue<number>;
}

const HOLD_MS = 400;

/**
 * One clock for everything that turns. Call it one time and give the result to every part of the face, so no part turns
 * without the others. With Reduce Motion the face takes the real direction at most every 400 ms, without a movement.
 */
export function useGuideTurn(bearing: SharedValue<number>, heading: SharedValue<number>): GuideTurn {
  const still = useReduceMotion();
  const live = useDerivedValue(() => ({ off: wrap180(bearing.value - heading.value), heading: heading.value }));
  const held = useSharedValue<{ off: number; heading: number } | null>(null);
  const rest = useSharedValue(0);
  useAnimatedReaction(
    // The end of a rest reads the direction again, so the last turn before the hand stops is never lost.
    () => (still && rest.value === 0 ? live.value : null),
    (now) => {
      if (!now || (held.value && Object.is(now.off, held.value.off) && Object.is(now.heading, held.value.heading))) return;
      held.value = now;
      rest.value = 1;
      rest.value = withTiming(0, { duration: HOLD_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never });
    },
    [still],
  );
  const off = useDerivedValue(() => (still && held.value ? held.value : live.value).off);
  const north = useDerivedValue(() => (still && held.value ? held.value : live.value).heading);
  return { off, heading: north };
}

/** A box of `size` in the middle of a box of `box`. Never 0 wide: Android cuts a faded view at its own edge. */
const middle = (size: number, box: number): ViewStyle => ({
  position: 'absolute',
  width: size,
  height: size,
  left: (box - size) / 2,
  top: (box - size) / 2,
});

/**
 * Fills the parent, centres its children and keeps the drawing from touches and screen readers. The words say it all.
 * Always left to right: React Native turns `left` into `right` for Arabic or Hebrew, and a direction never mirrors.
 */
export function GuideLayer({ children }: { children: ReactNode }) {
  return (
    <View
      style={[layer.fill, layer.compass]}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </View>
  );
}

const layer = StyleSheet.create({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  compass: { direction: 'ltr' },
  over: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  // The half of a turned box that lies before its upper edge.
  half: { position: 'absolute', top: 0, left: 0, height: '100%', width: '50%', overflow: 'hidden' },
});

/** A square drawing whose 0, 0 is its middle. */
export function Art({ reach, children }: { reach: number; children: ReactNode }) {
  return (
    <Svg width={reach * 2} height={reach * 2} viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`}>
      {children}
    </Svg>
  );
}

/** Where the place can be, given what the phone knows: a piece of the ring, `half` degrees to each side of the top. */
export function fanPath(r: number, half: number): string {
  'worklet';
  const inner = r * 0.62;
  const [x, y] = polar(half, r);
  const [u, v] = polar(half, inner);
  return `M${-x} ${y}A${r} ${r} 0 0 1 ${x} ${y}L${u} ${v}A${inner} ${inner} 0 0 0 ${-u} ${v}Z`;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface FanProps {
  radius: number;
  tint: string;
  shown: boolean;
  drawn: SharedValue<number>;
  spread: SharedValue<number>;
}

function Fan({ radius, tint, shown, drawn, spread }: FanProps) {
  const fade = useFade(shown);
  // Whole steps of 2 degrees: the path is drawn again only when the eye can see it.
  const half = useDerivedValue(() => (Number.isFinite(spread.value) ? Math.min(80, Math.round(spread.value / 2) * 2) : 80));
  const d = useAnimatedProps(() => ({ d: fanPath(radius, half.value) }));
  const turned = useAnimatedStyle(() => {
    const known = Number.isFinite(drawn.value);
    return { opacity: known ? fade.value : 0, transform: [{ rotate: `${known ? drawn.value : 0}deg` }] };
  });
  return (
    <Animated.View style={[layer.over, layer.fill, turned]}>
      <Art reach={radius}>
        <AnimatedPath animatedProps={d} fill={tint} fillOpacity={0.26} />
      </Art>
    </Animated.View>
  );
}

/** Slack behind the user, so the arc keeps its side while the hand sways past 180 degrees. */
const KEEP_SIDE_DEG = 7;

/**
 * The side of the arc: 1 right, -1 left. `was` is the side it had, 0 before the first frame. Only the slack behind the
 * user asks for it, so the first frame and a jump to the other side are right at once.
 */
export function turnSide(off: number, was: number): number {
  'worklet';
  if (was !== 0 && !(Math.abs(off) < 180 - KEEP_SIDE_DEG)) return was;
  return off < 0 ? -1 : 1;
}

/** How far there is to turn on the side of the arc: 0 to 187 degrees, and 0 without a direction. */
export function turnSize(off: number, side: number): number {
  'worklet';
  if (!Number.isFinite(off)) return 0;
  const size = off * side;
  return size < -90 ? size + 360 : Math.max(0, size);
}

/** The arc is worth reading only when there is more than a glance to turn. */
export function turnAlpha(size: number): number {
  'worklet';
  return Math.min(1, Math.max(0, (size - 40) / 5));
}

/**
 * The thick arc from the gap to the target, with a head: the way to turn. The full arc is drawn once. A half box that
 * turns with the head uncovers it, so nothing is drawn again while the hand turns.
 */
function TurnArc({ radius, color, shown, off }: { radius: number; color: string; shown: boolean; off: SharedValue<number> }) {
  const reach = radius + RING_ROOM;
  const box = reach * 2;
  const fade = useFade(shown);
  const kept = useSharedValue(0);
  useAnimatedReaction(
    () => off.value,
    (now) => {
      kept.value = turnSide(now, kept.value);
    },
  );
  // What a reaction writes is read one frame later, so the arc draws from `side` and never from `kept`.
  const side = useDerivedValue(() => turnSide(off.value, kept.value));
  const size = useDerivedValue(() => turnSize(off.value, side.value));
  const whole = useAnimatedStyle(() => ({ opacity: fade.value * turnAlpha(size.value), transform: [{ scaleX: side.value }] }));
  const edge = useAnimatedStyle(() => ({ transform: [{ rotate: `${size.value - 8}deg` }] }));
  const back = useAnimatedStyle(() => ({ transform: [{ rotate: `${8 - size.value}deg` }] }));
  const head = useAnimatedStyle(() => ({ transform: [{ rotate: `${size.value}deg` }] }));
  const [inX, inY] = polar(-9.5, radius - 17);
  const [outX, outY] = polar(-9.5, radius + 17);
  return (
    <Animated.View style={[layer.over, whole]}>
      <Animated.View style={[layer.over, edge]}>
        <View style={layer.half}>
          <Animated.View style={[middle(box, box), back]}>
            <Art reach={reach}>
              <Path d={arc(radius, GAP_DEG, 180)} fill="none" stroke={color} strokeWidth={9} strokeLinecap="round" />
            </Art>
          </Animated.View>
        </View>
      </Animated.View>
      <Animated.View style={[layer.over, head]}>
        <Art reach={reach}>
          <Path d={`M0 ${-radius}L${outX} ${outY}L${inX} ${inY}Z`} fill={color} />
        </Art>
      </Animated.View>
    </Animated.View>
  );
}

const SWELL_MS = 260;

interface GuideRingProps {
  radius: number;
  aim: GuideAim;
  turn: GuideTurn;
  /** courseDoor() in degrees. */
  door: SharedValue<number>;
  /** arrowTrust().errDeg: how wide the fan is. */
  spread: SharedValue<number>;
  /** How many pulses the hand has felt. The ring swells one time for each new one. */
  beats: number;
}

/** The ring. Open at the top until you face the place. Then it closes, and it fills when the direction is sure. */
export default function GuideRing({ radius, aim, turn, door, spread, beats }: GuideRingProps) {
  const t = useTokens();
  const still = useReduceMotion();
  const { tint } = guideColors(t, aim.sos);
  const ink = t.colors.text.primary;
  const box = (radius + RING_ROOM) * 2;
  const outer = radius * 2 + 7;
  const lock = useFade(aim.onCourse);
  const fill = useFade(discFills(aim));
  const drawn = useDerivedValue(() => settle(turn.off.value, door.value));
  const [before] = useState(beats);
  const swell = useSharedValue(0);
  useEffect(() => {
    if (beats === before || still) return;
    swell.value = 1;
    swell.value = withTiming(0, { duration: SWELL_MS, easing: Easing.linear });
  }, [beats, before, still, swell]);
  const swelling = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.035 * swell.value }] }));
  const open = useAnimatedStyle(() => ({ opacity: 1 - lock.value }));
  const closed = useAnimatedStyle(() => ({ opacity: lock.value }));
  const full = useAnimatedStyle(() => ({ opacity: fill.value }));
  const post = (deg: number) => `M${polar(deg, radius - 9).join(' ')}L${polar(deg, radius + 11).join(' ')}`;
  return (
    <GuideLayer>
      <Animated.View style={[{ width: box, height: box }, swelling]}>
        <Fan radius={radius} tint={tint} shown={aim.trust === 'rough'} drawn={drawn} spread={spread} />
        <Animated.View style={[layer.over, open]}>
          <Art reach={radius + RING_ROOM}>
            <Path d={arc(radius, GAP_DEG, 360 - GAP_DEG)} fill="none" stroke={ink} strokeOpacity={0.36} strokeWidth={4} strokeLinecap="round" />
            <Path d={post(-GAP_DEG) + post(GAP_DEG)} fill="none" stroke={ink} strokeWidth={6} strokeLinecap="round" />
          </Art>
        </Animated.View>
        <Animated.View style={[middle(outer, box), { borderRadius: outer / 2, borderWidth: 7, borderColor: ink }, closed]} />
        <Animated.View style={[middle(outer, box), { borderRadius: outer / 2, backgroundColor: tint }, full]} />
        <TurnArc radius={radius} color={ink} shown={aim.trust === 'sure' && !aim.onCourse} off={turn.off} />
      </Animated.View>
    </GuideLayer>
  );
}

/** How much of the place shows at a distance: nothing at SPOT_FROM_M outside its circle, all of it 25 m closer. */
export function spotAlpha(distanceM: number, kind: GuideKind): number {
  'worklet';
  return Number.isFinite(distanceM) ? Math.min(1, Math.max(0, (ARRIVE_M[kind] + SPOT_FROM_M - distanceM) / 25)) : 0;
}

interface GuideSpotProps {
  /** The size of the free space. */
  width: number;
  height: number;
  kind: GuideKind;
  turn: GuideTurn;
  distanceM: SharedValue<number>;
  /** An area only: its rings in metres [east, north] of the user. Leave it out while the area is far away. */
  outline?: readonly (readonly (readonly [east: number, north: number])[])[];
}

/** The place at true scale, coming in from its own side: a circle as large as "here", or the outline of an area. */
export function GuideSpot({ width, height, kind, turn, distanceM, outline }: GuideSpotProps) {
  const t = useTokens();
  const { tint } = guideColors(t, kind === 'sos');
  const fillOpacity = t === tokensForTheme('daylight') ? 0.14 : 0.2;
  const { off, heading } = turn;
  const size = ARRIVE_M[kind] * DP_PER_M * 2 + 3;
  const circle = useAnimatedStyle(() => {
    const alpha = Number.isFinite(off.value) ? spotAlpha(distanceM.value, kind) : 0;
    const away = alpha > 0 ? distanceM.value * DP_PER_M : 0;
    return { opacity: alpha, transform: [{ rotate: `${alpha > 0 ? off.value : 0}deg` }, { translateY: -away }] };
  });
  const area = useAnimatedStyle(() => {
    const alpha = Number.isFinite(heading.value) ? spotAlpha(distanceM.value, kind) : 0;
    return { opacity: alpha, transform: [{ rotate: `${alpha > 0 ? -heading.value : 0}deg` }] };
  });
  if (kind !== 'zone') {
    const round = { borderRadius: size / 2 };
    return (
      <GuideLayer>
        <Animated.View style={[{ width: size, height: size, borderWidth: 3, borderColor: tint }, round, circle]}>
          <View style={[layer.over, round, { backgroundColor: tint, opacity: fillOpacity }]} />
        </Animated.View>
      </GuideLayer>
    );
  }
  if (!outline?.length) return null;
  const d = outline.map((ring) => `M${ring.map(([e, n]) => `${e * DP_PER_M} ${-n * DP_PER_M}`).join('L')}Z`).join('');
  return (
    <GuideLayer>
      <Animated.View style={area}>
        <Art reach={Math.ceil(Math.hypot(width, height) / 2)}>
          <Path d={d} fill={tint} fillOpacity={fillOpacity} fillRule="evenodd" stroke={tint} strokeWidth={3} strokeLinejoin="round" />
        </Art>
      </Animated.View>
    </GuideLayer>
  );
}

const MARKS_MAX = 3;
const NAME_SCALE = 1.2;
const NAME_WIDTH = 74;
/** Above and below the text of a label, and at its two ends. */
const LABEL_PAD = 6;
const LABEL_GAP = 6;
const BAR_WIDTH = 4;

/** The room for a stage name: the ring, the width of the screen, and the largest label there can be. */
export interface LabelRoom {
  radius: number;
  screen: number;
  width: number;
  height: number;
}

/** A name fades over this many dp before it touches another name or the arrow. */
const NAME_FADE = 6;
/** Names never move out further than this from the middle: the edge of a phone stops them there anyway. */
const NAME_FAR = 150;

const ofRing = (at?: string): number => (Number(at) / 256 - 1) * ARROW_OF_RING;
/** The arrow as it points up: its corners, how far its round edge goes past them, and its reach. The ring has radius 1. */
const ARROW_CORNERS = [...ARROW_PATH.matchAll(/([\d.]+) ([\d.]+)/g)].map(([, x, y]) => [ofRing(x), ofRing(y)] as const);
const ARROW_EDGE = (ARROW_ROUND / 512) * ARROW_OF_RING;
const ARROW_REACH = Math.max(...ARROW_CORNERS.map(([x, y]) => Math.hypot(x, y))) + ARROW_EDGE;

/**
 * The middle of a label at `deg`, pushed in from the edge of a screen that is `free` dp wider than it. It stands on the
 * ring. On a small ring it moves out in its own direction until the arrow can turn past its text.
 */
function labelAt(deg: number, { radius, width, height }: LabelRoom, free: number): [x: number, y: number] {
  'worklet';
  const [dx, dy] = polar(deg, 1);
  const past = radius * ARROW_REACH + NAME_FADE + (width / 2 - LABEL_PAD) * Math.abs(dx) + (height / 2 - LABEL_PAD) * Math.abs(dy);
  const r = Math.max(radius + 2, Math.min(NAME_FAR, past));
  const most = Math.max(0, free / 2 - 3);
  return [Math.min(most, Math.max(-most, dx * r)), dy * r];
}

/**
 * The free dp between a flat box and an outline of straight edges, 0 or less when they touch. An edge and the box are
 * apart when one of three lines parts them: upright, level, or along the edge. It never says more than the real distance.
 */
function boxGap(outline: readonly (readonly [x: number, y: number])[], x: number, y: number, halfW: number, halfH: number): number {
  'worklet';
  return Math.min(
    ...outline.map(([fromX, fromY], i) => {
      const [toX, toY] = outline[(i + 1) % outline.length]!;
      const dx = Math.abs(toX - fromX);
      const dy = Math.abs(toY - fromY);
      const midX = (fromX + toX) / 2 - x;
      const midY = (fromY + toY) / 2 - y;
      const across = Math.abs(midX * (toY - fromY) - midY * (toX - fromX)) - halfW * dy - halfH * dx;
      return Math.max(Math.abs(midX) - dx / 2 - halfW, Math.abs(midY) - dy / 2 - halfH, across / Math.hypot(dx, dy));
    }),
  );
}

/**
 * How strongly each stage name shows. The gap, the tip of the arrow and the fan stay clear, two names never touch, the
 * arrow never lies over a name, and at most three show. Labels lie flat, so below and above the ring the angle between
 * two names says too little: their boxes must be apart too. A name fades over its last 4 degrees to the gap, the tip and
 * the fan, and over its last 6 dp to the arrow and to an earlier name. The first stage in the list wins, so a later name
 * goes at once when an earlier one takes its place. `drawn` is the angle at which the arrow stands. NaN: no arrow.
 */
export function landmarkAlphas(
  bearings: readonly number[],
  heading: number,
  off: number,
  clear: number,
  fanHalf: number,
  label: LabelRoom,
  drawn = NaN,
): number[] {
  'worklet';
  const { radius, screen, width, height } = label;
  const [tipX, tipY] = polar(drawn, radius);
  const arrow = Number.isFinite(drawn) ? ARROW_CORNERS.map(([x, y]) => [-x * tipY - y * tipX, x * tipX - y * tipY] as const) : [];
  const put: [deg: number, x: number, y: number][] = [];
  return bearings.map((bearing) => {
    const at = wrap180(bearing - heading);
    const room = Math.min(Math.abs(at) - clear - 2, Math.abs(wrap180(at - off)) - Math.max(clear, fanHalf > 0 ? fanHalf + clear - 6 : 0));
    // NaN fails this test too: without a direction no name shows.
    if (!(room > 0) || put.length === MARKS_MAX) return 0;
    const [x, y] = labelAt(at, label, screen - width);
    // The free dp from the bar and the text to the arrow, and from the whole label to the closest name before it.
    const beside = boxGap(arrow, x, y, width / 2 - LABEL_PAD, height / 2 - LABEL_PAD) - radius * ARROW_EDGE;
    const apart = Math.min(
      beside,
      ...put.map(([deg, u, v]) => (Math.abs(wrap180(at - deg)) < 26 ? 0 : Math.max(Math.abs(x - u) - width, Math.abs(y - v) - height))),
    );
    if (apart <= 0) return 0;
    put.push([at, x, y]);
    return Math.min(1, room / 4, apart / NAME_FADE);
  });
}

export interface GuideLandmark {
  id: string;
  name: string;
  color?: string;
  /** True bearing from the user to the stage. */
  bearingDeg: number;
}

interface GuideLandmarksProps {
  width: number;
  radius: number;
  /** Placed stages, the most useful first, without the target. */
  stages: readonly GuideLandmark[];
  aim: GuideAim;
  turn: GuideTurn;
  /** courseDoor() in degrees. */
  door: SharedValue<number>;
  spread: SharedValue<number>;
}

/** Up to three stages at their true direction on the rim. People see the stage lights, so this proves the arrow right. */
export function GuideLandmarks({ width, radius, stages, aim, turn, door, spread }: GuideLandmarksProps) {
  const { fontScale } = useWindowDimensions();
  const fade = useFade(!aim.onCourse);
  const s = useStyles();
  const scale = Math.min(fontScale, NAME_SCALE);
  const nameWidth = NAME_WIDTH * scale;
  const label: LabelRoom = {
    radius,
    screen: width,
    width: nameWidth + BAR_WIDTH + LABEL_GAP + LABEL_PAD * 2,
    height: (s.name.lineHeight ?? 0) * scale + LABEL_PAD * 2,
  };
  const bearings = stages.map((stage) => stage.bearingDeg);
  const clear = GAP_DEG + (nameWidth / 2 + 12) / radius / RAD;
  const rough = aim.trust === 'rough';
  const { off, heading } = turn;
  const ids = stages.map((stage) => stage.id);
  // The names that show go first, in the order in which they came. So the hand that shakes at a limit, or a new position
  // that makes another stage the closest, never switches two names on and off: the new one waits until there is room.
  const shown = useSharedValue<string[]>([]);
  const names = useDerivedValue(() => {
    const order = [...shown.value.filter((id) => ids.includes(id)), ...ids.filter((id) => !shown.value.includes(id))];
    const alphas = landmarkAlphas(
      order.map((id) => bearings[ids.indexOf(id)]!),
      heading.value, off.value, clear, rough ? Math.min(80, spread.value) : 0, label, settle(off.value, door.value),
    );
    return order.map((id, i) => ({ id, alpha: alphas[i]! }));
  });
  useAnimatedReaction(
    () => names.value.filter(({ alpha }) => alpha > 0).map(({ id }) => id),
    (now) => {
      if (now.join() !== shown.value.join()) shown.set(now);
    },
  );
  const all = useAnimatedStyle(() => ({ opacity: fade.value }));
  return (
    <GuideLayer>
      <Animated.View style={[layer.fill, all]}>
        {stages.map((stage) => (
          <Landmark key={stage.id} {...{ stage, names, heading, label, nameWidth }} />
        ))}
      </Animated.View>
    </GuideLayer>
  );
}

interface LandmarkProps {
  stage: GuideLandmark;
  names: SharedValue<{ id: string; alpha: number }[]>;
  heading: SharedValue<number>;
  label: LabelRoom;
  nameWidth: number;
}

function Landmark({ stage, names, heading, label, nameWidth }: LandmarkProps) {
  const t = useTokens();
  const s = useStyles();
  const own = useSharedValue(nameWidth);
  const { id, bearingDeg } = stage;
  const place = useAnimatedStyle(() => {
    const at = bearingDeg - heading.value;
    // Without a direction the name is hidden, and its place must still be a number.
    const [x, y] = labelAt(Number.isFinite(at) ? at : 0, label, label.screen - own.value);
    return { opacity: names.value.find((name) => name.id === id)?.alpha ?? 0, transform: [{ translateX: x }, { translateY: y }] };
  });
  const base = safeStageColor(stage.color, t.colors.stage.fallback);
  const color = t === tokensForTheme('daylight') ? shadeForDaylight(base) : base;
  return (
    <Animated.View style={[s.landmark, place]} onLayout={(e) => { own.value = e.nativeEvent.layout.width; }}>
      <View style={[s.bar, { backgroundColor: color }]} />
      <Text style={[s.name, { maxWidth: nameWidth }]} numberOfLines={1} maxFontSizeMultiplier={NAME_SCALE}>
        {stage.name}
      </Text>
    </Animated.View>
  );
}

const useStyles = makeStyles((t) => ({
  landmark: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: LABEL_GAP,
    paddingHorizontal: LABEL_PAD,
    paddingVertical: LABEL_PAD,
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.primary,
  },
  bar: {
    width: BAR_WIDTH,
    alignSelf: 'stretch',
    borderRadius: t.radii.pill,
  },
  name: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
}));
