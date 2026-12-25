import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useAuthStore, useLiveLocationStore, useUIStore } from '@festie/shared/stores';
import { useSosCrew } from '@festie/shared/hooks/useSosCrew';
import { SOS_CONTROL } from '@festie/shared/constants';
import { durationEffects, elevation, spacing } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useSosRaise } from '../hooks/useSosRaise';
import EndFade from './EndFade';

export const SOS_CONTROL_SIZE = 64;
const SIZE = SOS_CONTROL_SIZE;
/** Gap between the control and the bottom edge of the screen body. The docked row pads by the same, so SOS keeps its place between tabs. */
const BOTTOM_GAP = spacing[2];
/** What a toast adds to its bottom offset so it never covers the control: the button and the gap under it. */
export const SOS_CLEARANCE = SOS_CONTROL_SIZE + BOTTOM_GAP;
const RING_STROKE = 4;
const RING_R = (SIZE - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_R;
/** A friend needs help: the red ring beats this many times, then stands still. The same times as sos-fab-alerting on the web. */
const BEATS = 3;
const BEAT_MS = 700;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function useScreenReaderEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((on) => mounted && setEnabled(on))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return enabled;
}

interface SosControlProps {
  /** The crew the SOS goes to. Renders no button without one, or for a guest. */
  crewId: string | null | undefined;
  /** Space the screen already gives to a native tab bar that overlays content. Floating form only. */
  bottomInset?: number;
  /** Takes its own row in the layout flow, so a scroll body ends above it. Without it the control floats. */
  docked?: boolean;
  /** Fills the docked row left of the button, and stays when the button hides. */
  children?: ReactNode;
}

/**
 * The one SOS control: a round press-and-hold button at the bottom right. A press that lasts
 * SOS_CONTROL.holdMs fills the ring and opens the confirm. With a screen reader on, a double-tap
 * opens the same confirm and needs no hold. It hides while your own SOS is live.
 */
export default function SosControl({ crewId, bottomInset = 0, docked = false, children }: SosControlProps) {
  const t = useTokens();
  const s = useStyles();
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReaderEnabled();
  const userId = useAuthStore((st) => st.user?.id);
  const activeSosList = useLiveLocationStore((st) => st.activeSosList);
  const crewSos = useMemo(() => activeSosList.filter((e) => e.crewId === crewId), [activeSosList, crewId]);
  const { confirmRaise, raising } = useSosRaise(crewId ?? null, useSosCrew(crewId));

  const hold = useSharedValue(0);
  const glow = useSharedValue(0);
  const alerting = crewSos.length > 0;
  useEffect(() => {
    if (!alerting || reduceMotion) {
      glow.value = 0;
      return;
    }
    glow.value = withSequence(
      withRepeat(withTiming(1, { duration: BEAT_MS, easing: Easing.out(Easing.cubic) }), BEATS, false),
      withTiming(0, { duration: durationEffects.fast }),
    );
  }, [alerting, reduceMotion, glow]);

  // The round cap of an empty ring still draws a dot at 12 o'clock on some pixel densities.
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_LENGTH * (1 - hold.value),
    strokeOpacity: hold.value > 0 ? 1 : 0,
  }));
  // At 0, before the beats, after them and with Reduce Motion, the ring is a still outline.
  const alertStyle = useAnimatedStyle(() => ({
    opacity: 1 - glow.value,
    transform: [{ scale: 1 + glow.value * 0.18 }],
  }));

  const hidden = !userId || !crewId || crewSos.some((e) => e.userId === userId);
  if (hidden && !(docked && children)) return null;

  const release = () => {
    cancelAnimation(hold);
    hold.value = reduceMotion ? 0 : withTiming(0, { duration: durationEffects.fast });
  };

  const control = hidden ? null : (
    <View style={[s.wrap, !docked && [s.floating, { bottom: bottomInset + BOTTOM_GAP }]]} pointerEvents="box-none">
      {alerting ? <Animated.View pointerEvents="none" style={[s.alertRing, alertStyle]} /> : null}
      <Pressable
        testID="sos-control"
        style={s.button}
        delayLongPress={SOS_CONTROL.holdMs}
        onPressIn={() => {
          // Reduce motion leaves the ring empty: a full ring on touch would claim the hold had finished.
          hold.value = reduceMotion ? 0 : withTiming(1, { duration: SOS_CONTROL.holdMs, easing: Easing.linear });
        }}
        onPressOut={release}
        onLongPress={confirmRaise}
        onPress={() => {
          // A screen reader's double-tap is a plain press: open the confirm, no hold needed.
          if (screenReader) confirmRaise();
          else useUIStore.getState().showToast(SOS_CONTROL.tapHint);
        }}
        disabled={raising}
        accessibilityRole="button"
        accessibilityLabel={SOS_CONTROL.name}
        accessibilityHint={SOS_CONTROL.hint}
        accessibilityState={{ disabled: raising, busy: raising }}
        accessibilityActions={[{ name: 'activate', label: SOS_CONTROL.name }]}
        onAccessibilityAction={(e) => {
          // Voice Control, Switch Control and keyboards cannot hold: they open the confirm instead.
          if (e.nativeEvent.actionName === 'activate') confirmRaise();
        }}
      >
        <Svg width={SIZE} height={SIZE} viewBox="0 0 64 64" style={s.ring} pointerEvents="none">
          <AnimatedCircle
            cx={32}
            cy={32}
            r={RING_R}
            fill="none"
            stroke={t.colors.text.onAccent}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={RING_LENGTH}
            animatedProps={ringProps}
            rotation={-90}
            origin="32, 32"
          />
        </Svg>
        {raising ? (
          <ActivityIndicator color={t.colors.text.onAccent} />
        ) : (
          <>
            <Ionicons name="alert-circle" size={t.iconSize.md} color={t.colors.text.onAccent} />
            <Text style={s.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              SOS
            </Text>
          </>
        )}
      </Pressable>
    </View>
  );
  return docked ? (
    <View style={s.docked}>
      <EndFade visible side="bottom" />
      {children ? <View style={s.beside}>{children}</View> : null}
      {control}
    </View>
  ) : (
    control
  );
}

const useStyles = makeStyles((t) => ({
  // The wrapper has the fixed size and any absolute position, so the button never collapses to 0x0
  // on Android New Architecture.
  wrap: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floating: {
    position: 'absolute',
    right: t.spacing[4],
  },
  docked: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[1],
    paddingBottom: t.spacing[2],
  },
  // As high as the button, so the row does not jump when the button hides.
  beside: {
    flex: 1,
    minHeight: SIZE,
    justifyContent: 'center',
  },
  alertRing: {
    position: 'absolute',
    top: -6,
    bottom: -6,
    left: -6,
    right: -6,
    borderRadius: t.radii.pill,
    borderWidth: 3,
    borderColor: t.colors.accent.coralStrong,
  },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.accent.coralStrong,
    ...elevation.low,
  },
  ring: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  label: {
    ...typeStyle('body', 700),
    // Tight, so the sign and the word stay one group in the middle of the ring.
    lineHeight: undefined,
    color: t.colors.text.onAccent,
  },
}));
