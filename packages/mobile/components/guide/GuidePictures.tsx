import { useEffect, type ReactNode } from 'react';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import { FESTIE_ICONS } from '@festie/shared/brand';
import { amenityGlyph, amenityIconPath, getInitials, normalizeIdentityName, shadeForDaylight } from '@festie/shared/utils';
import { duration } from '@festie/shared/tokens';
import { posterFont, tokensForTheme, useTokens, type Tokens } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { contrastRatio, inkOnFill } from '../../lib/inkOnFill';
import { safeStageColor } from '../../lib/stageColor';
import { Art, DP_PER_M, GuideLayer, easeOut, guideColors, polar } from './GuideRing';

/*
 * What shows in the place of the arrow when no arrow is honest, and when the target is a person. Each picture fills its
 * parent like the arrow face, fades in one time when it mounts, and is for the eye only: the words say the same.
 */

/** What the disc of the target needs. A GuidePlace fits; add the colour of a stage or an area. */
export type GuideMark = Pick<GuidePlace, 'kind' | 'name' | 'amenityType'> & { color?: string };

const STAGE_ICON = ['M3 19.5H21', 'M5 19.5V5H19V19.5', 'M5 5C8.5 7 9 10 8.4 13.5', 'M19 5C15.5 7 15 10 15.6 13.5'];
const AREA_ICON = ['M4 8.5V4H8.5M15.5 4H20V8.5M20 15.5V20H15.5M8.5 20H4V15.5'];
/** Moves a capital letter from the middle of its box onto its base line. */
const TO_BASE_LINE = 0.35;

const isDaylight = (t: Tokens): boolean => t === tokensForTheme('daylight');

function markFill(mark: GuideMark, t: Tokens): string {
  switch (mark.kind) {
    case 'sos':
      return t.colors.accent.coralStrong;
    case 'meeting-point':
    case 'peer':
      return t.colors.accent.aqua;
    case 'stage':
    case 'zone': {
      const color = safeStageColor(mark.color, t.colors.stage.fallback);
      return isDaylight(t) ? shadeForDaylight(color) : color;
    }
    default:
      return amenityGlyph(mark.amenityType, isDaylight(t) ? 'daylight' : 'stage').color;
  }
}

function markIcon({ kind, amenityType }: GuideMark): { paths: readonly string[]; size: number; line: number } {
  if (kind === 'meeting-point') return { paths: FESTIE_ICONS.meet.line, size: 1.25, line: 2.4 };
  if (kind === 'stage') return { paths: STAGE_ICON, size: 1.2, line: 2.6 };
  if (kind === 'zone') return { paths: AREA_ICON, size: 1.15, line: 2.6 };
  return { paths: [amenityIconPath(amenityType)], size: 1.2, line: 2.6 };
}

/** One or two letters, or the "!" of an SOS. Part of the drawing, so they do not grow with the text setting. */
function Letters({ text, y = 0, size, color }: { text: string; y?: number; size: number; color: string }) {
  return (
    <SvgText {...posterFont(700)} y={y + size * TO_BASE_LINE} fontSize={size} fill={color} textAnchor="middle">
      {text}
    </SvgText>
  );
}

/**
 * The disc of the target with its middle at 0, 0. `lost`: empty and dashed, because nobody is there any more. `plain`:
 * only the disc, without the rings that make it the target.
 */
function Mark({ mark, r, lost = false, plain = false }: { mark: GuideMark; r: number; lost?: boolean; plain?: boolean }) {
  const t = useTokens();
  const { kind } = mark;
  const fill = markFill(mark, t);
  const edge = isDaylight(t) ? t.colors.text.primary : t.colors.text.onAccent;
  // The ink of the theme, as on the map, unless a stage colour hides it.
  const themeInk = kind === 'sos' ? t.colors.text.onAccent : t.colors.text.onLightAccent;
  const readable = contrastRatio(themeInk, fill) >= 3;
  const ink = lost ? t.colors.text.primary : readable ? themeInk : inkOnFill(fill, t.colors.text.onAccent, t.colors.text.onDark);
  const shape = (half: number, look: { fill: string; stroke?: string; strokeWidth?: number; strokeDasharray?: number[] }) =>
    kind === 'meeting-point' ? (
      <Rect x={-half} y={-half} width={half * 2} height={half * 2} rx={half * 0.55} {...look} />
    ) : (
      <Circle r={half} {...look} />
    );
  const icon = markIcon(mark);
  const scale = (r * icon.size) / 24;
  return (
    <>
      {lost || plain ? null : shape(r + 6, { fill: guideColors(t, kind === 'sos').tint })}
      {lost || plain ? null : shape(r + 3, { fill: t.colors.bg.primary })}
      {shape(r, {
        fill: lost ? t.colors.bg.primary : fill,
        stroke: lost ? t.colors.text.secondary : plain ? undefined : edge,
        strokeWidth: 2,
        strokeDasharray: lost ? [4, 3] : undefined,
      })}
      {kind === 'peer' || kind === 'sos' ? (
        <Letters
          text={kind === 'sos' ? '!' : getInitials(normalizeIdentityName(mark.name))}
          size={r * (kind === 'sos' ? 1.25 : 0.95)}
          color={ink}
        />
      ) : (
        <G transform={`scale(${scale}) translate(-12 -12)`} fill="none" stroke={ink} strokeWidth={icon.line} strokeLinecap="round" strokeLinejoin="round">
          {icon.paths.map((d) => (
            <Path key={d} d={d} />
          ))}
        </G>
      )}
    </>
  );
}

/** The same disc in a list, `size` wide. */
export function GuideDisc({ mark, size }: { mark: GuideMark; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} accessible={false} importantForAccessibility="no">
      <Mark mark={mark} r={size / 2} plain />
    </Svg>
  );
}

/** Dots and gaps that go round a circle without a seam. */
function dashes(r: number, dot: number, gap: number): number[] {
  const round = 2 * Math.PI * r;
  return [dot, round / Math.round(round / (dot + gap)) - dot];
}

/** From nothing to whole, one time. `grow` is the size it starts from; with Reduce Motion it does not grow. */
function Appear({ grow = 1, slow = false, children }: { grow?: number; slow?: boolean; children: ReactNode }) {
  const still = useReduceMotion();
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = withTiming(1, { duration: slow ? duration.slow : duration.med, easing: easeOut });
  }, [shown, slow]);
  const style = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ scale: still ? 1 : grow + (1 - grow) * shown.value }],
  }));
  return (
    <GuideLayer>
      <Animated.View style={style}>{children}</Animated.View>
    </GuideLayer>
  );
}

/** A clock from 0 to `total` ms that ends by itself, so nothing here runs for ever. */
function useClock(total: number, runs: boolean): SharedValue<number> {
  const ms = useSharedValue(0);
  useEffect(() => {
    ms.value = 0;
    if (!runs) return undefined;
    ms.value = withTiming(total, { duration: total, easing: Easing.linear });
    return () => cancelAnimation(ms);
  }, [ms, runs, total]);
  return ms;
}

interface PictureProps {
  /** Radius of the ring, from guideRingRadius(). */
  radius: number;
}

/** "You are here" in the middle of a picture. */
function You({ t }: { t: Tokens }) {
  return <Circle r={13} fill={t.colors.map.self} stroke={t.colors.text.onAccent} strokeWidth={4} />;
}

/**
 * North up, for a phone that does not know which way it faces: four letters, a dotted line and the place. Never an
 * arrow. `bearingDeg` is the true bearing from the user to the place.
 */
export function GuideDial({ radius, mark, bearingDeg }: PictureProps & { mark: GuideMark; bearingDeg: number }) {
  const t = useTokens();
  const { tint } = guideColors(t, mark.kind === 'sos');
  const letter = Math.min(20, Math.max(12, radius * 0.13));
  const known = Number.isFinite(bearingDeg);
  const [x, y] = polar(known ? bearingDeg : 0, radius * 0.66);
  const [fromX, fromY] = polar(known ? bearingDeg : 0, 26);
  return (
    <Appear>
      <Art reach={radius + 22}>
        <Circle r={radius} fill="none" stroke={t.colors.text.primary} strokeOpacity={0.36} strokeWidth={3} />
        {['N', 'E', 'S', 'W'].map((name, i) => {
          const [cx, cy] = polar(i * 90, radius);
          return (
            <G key={name} transform={`translate(${cx} ${cy})`}>
              <Circle r={letter} fill={t.colors.bg.primary} />
              <Letters text={name} size={letter} color={i ? t.colors.text.secondary : t.colors.text.primary} />
            </G>
          );
        })}
        {known ? (
          <Path d={`M${fromX} ${fromY}L${x} ${y}`} stroke={tint} strokeWidth={6} strokeLinecap="round" strokeDasharray={[1, 14]} />
        ) : null}
        <You t={t} />
        {known ? (
          <G transform={`translate(${x} ${y})`}>
            <Mark mark={mark} r={16 * Math.min(1.5, radius / 100)} />
          </G>
        ) : null}
      </Art>
    </Appear>
  );
}

const EIGHT_ROUND_MS = 2600;
const EIGHT_ROUNDS = 3;

/** The spot of the phone on the figure 8, `round` from 0 to 1. */
export function eightAt(round: number, half: number): [x: number, y: number] {
  'worklet';
  const a = round * 2 * Math.PI;
  return [Math.sin(a) * half, Math.sin(2 * a) * half * 0.44];
}

/** The movement that mends the compass: a phone that draws an 8 three times, then rests. */
export function GuideEight({ radius }: PictureProps) {
  const t = useTokens();
  const still = useReduceMotion();
  const half = Math.min(radius * 0.72, 118);
  const ms = useClock(EIGHT_ROUND_MS * EIGHT_ROUNDS, !still);
  const phone = useAnimatedStyle(() => {
    const round = still ? 0.12 : (ms.value / EIGHT_ROUND_MS) % 1;
    const [x, y] = eightAt(round, half);
    const [nextX, nextY] = eightAt(round + 0.01, half);
    return { transform: [{ translateX: x }, { translateY: y }, { rotate: `${Math.atan2(nextY - y, nextX - x) * 0.35}rad` }] };
  });
  const line = Array.from({ length: 80 }, (_, i) => eightAt(i / 80, half).join(' ')).join('L');
  return (
    <Appear>
      <Art reach={half + 44}>
        <Path d={`M${line}Z`} fill="none" stroke={t.colors.text.primary} strokeOpacity={0.3} strokeWidth={6} strokeLinejoin="round" />
      </Art>
      <GuideLayer>
        <Animated.View style={phone}>
          <Art reach={42}>
            <Rect x={-25} y={-40} width={50} height={80} rx={13} fill={t.colors.bg.primary} />
            <Rect x={-20} y={-35} width={40} height={70} rx={9} fill={t.colors.accent.amber} />
            <Rect x={-15} y={-28} width={30} height={52} rx={3} fill={t.colors.bg.primary} />
          </Art>
        </Animated.View>
      </GuideLayer>
    </Appear>
  );
}

/** GPS is as wide as the way: you in the middle of a dotted circle that holds the place somewhere. */
export function GuideNear({ radius, errorM, sos = false }: PictureProps & { errorM: number; sos?: boolean }) {
  const t = useTokens();
  const { tint } = guideColors(t, sos);
  const most = Math.max(80, radius);
  const r = Number.isFinite(errorM) ? Math.min(most, Math.max(74, errorM * DP_PER_M)) : most;
  return (
    <Appear grow={0.8} slow>
      <Art reach={r + 4}>
        <Circle r={r} fill={tint} fillOpacity={isDaylight(t) ? 0.12 : 0.16} />
        <Circle r={r} fill="none" stroke={tint} strokeWidth={6} strokeLinecap="round" strokeDasharray={dashes(r, 3, 13)} />
        <You t={t} />
      </Art>
    </Appear>
  );
}

/** The guide stops looking after this and says "No GPS here". */
const SEARCH_MS = 20_000;

/**
 * The place in a still ring. `searching`: a piece of the ring goes round while the phone looks for you, 20 s at most.
 * Without it: no permission, location off, no GPS, far away. A map can take its place later.
 */
export function GuideSearch({ radius, mark, searching }: PictureProps & { mark: GuideMark; searching: boolean }) {
  const t = useTokens();
  const still = useReduceMotion();
  const ms = useClock(SEARCH_MS, searching && !still);
  const turning = useAnimatedStyle(() => ({ transform: [{ rotate: `${ms.value / 420}rad` }] }));
  const [x, y] = polar(63, radius);
  return (
    <Appear>
      <Art reach={radius + 4}>
        <Circle r={radius} fill="none" stroke={t.colors.text.primary} strokeOpacity={0.2} strokeWidth={3} />
        <Mark mark={mark} r={16 * Math.min(2, radius / 70)} />
      </Art>
      {searching ? (
        <GuideLayer>
          <Animated.View style={turning}>
            <Art reach={radius + 4}>
              <Path d={`M0 ${-radius}A${radius} ${radius} 0 0 1 ${x} ${y}`} fill="none" stroke={t.colors.text.primary} strokeWidth={7} strokeLinecap="round" />
            </Art>
          </Animated.View>
        </GuideLayer>
      ) : null}
    </Appear>
  );
}

/**
 * Someone, not a place: their disc with the ring closed round them. No flag and no fold, because now you look up.
 * `lost`: the ring is dotted and the disc is empty. They stopped sharing, the SOS was cleared or the place is gone.
 */
export function GuidePerson({ radius, mark, lost = false }: PictureProps & { mark: GuideMark; lost?: boolean }) {
  const t = useTokens();
  const { tint } = guideColors(t, mark.kind === 'sos');
  return (
    <Appear grow={lost ? 1 : 0.86} slow>
      <Art reach={radius + 4}>
        <Circle
          r={radius}
          fill="none"
          stroke={lost ? t.colors.text.secondary : tint}
          strokeWidth={lost ? 5 : 7}
          strokeLinecap="round"
          strokeDasharray={lost ? dashes(radius, 1, 14) : undefined}
        />
        <Mark mark={mark} r={(lost ? 10 : 16) * Math.min(3.4, radius / 38)} lost={lost} />
      </Art>
    </Appear>
  );
}
