import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { durationEffects, durationSpatial, easing, spacing, spring } from '@festie/shared/tokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { isSheetDrag, releaseClosesSheet, sheetBottomInset, sheetDragOffset } from '../lib/sheetLayout';
import { ModalToastHost } from './Toaster';
import KeyboardAvoidingRoot, { keyboardGlide } from './KeyboardAvoidingRoot';
import AppPressable from './AppPressable';
import AskHost from './AskHost';
import SheetTitle from './SheetTitle';

/** Height of a sheet with steps at the normal text size. It never passes `maxHeight`. */
const STEPS_H = 440;
/** Top of the title row, under the grabber. */
const TITLE_TOP = spacing[5];

interface SheetShellProps {
  visible: boolean;
  onClose: () => void;
  backdropLabel: string;
  maxHeight?: DimensionValue;
  keyboardAvoiding?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Stands in one row with the X. A string is drawn as SheetTitle, an element as it is. */
  title?: ReactNode;
  /** The last row, for example ActionRow. It never scrolls. */
  footer?: ReactNode;
  /** One height for all steps of a sheet, so the last row does not move. */
  steps?: boolean;
  children: ReactNode;
}

interface SheetContentProps extends Omit<SheetShellProps, 'maxHeight' | 'keyboardAvoiding'> {
  maxHeight: DimensionValue;
  keyboardAvoiding: boolean;
  onExited: () => void;
}

/** Some callers empty the sheet as they close it, so the last content stays while the sheet slides out. */
const HeldContent = memo(
  function HeldContent({ children }: { held: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => next.held,
);

/**
 * The sheet's one motion value: `y` is 0 when open and the panel height when closed. The scrim reads
 * it too, so the page behind brightens under the finger. Reduce Motion fades in place instead.
 */
function useSheetMotion({ visible, onClose, onExited, keyboardAvoiding }: Pick<SheetContentProps, 'visible' | 'onClose' | 'onExited' | 'keyboardAvoiding'>) {
  const reduceMotion = useReduceMotion();
  const y = useSharedValue(0);
  const height = useSharedValue(1);
  // The closed place is unknown until the first layout, so the sheet stays unseen until then.
  const shown = useSharedValue(0);
  const measured = useRef(0);
  const leaving = useRef(false);

  const fade = { duration: durationEffects.fast, reduceMotion: ReduceMotion.Never };
  const enter = (config: { velocity?: number; overshootClamping?: boolean } = {}) => {
    leaving.current = false;
    shown.set(reduceMotion ? withTiming(1, fade) : 1);
    y.set(reduceMotion ? 0 : withSpring(0, { ...spring.touch, ...config }));
  };
  /** `velocity` (pt/s) is set only when a finger let go; the X, the scrim and Back leave on a fixed time. */
  const leave = (velocity?: number) => {
    leaving.current = true;
    const keyboard = keyboardAvoiding ? (Keyboard.metrics()?.height ?? 0) : 0;
    if (keyboard) Keyboard.dismiss();
    const closed = measured.current + keyboard;
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(onExited);
    };
    if (reduceMotion) shown.set(withTiming(0, fade, done));
    else if (velocity === undefined) {
      y.set(withTiming(closed, { duration: durationSpatial.med, easing: Easing.bezier(...easing.out.bezier) }, done));
    } else y.set(withSpring(closed, { ...spring.touch, velocity, overshootClamping: true }, done));
  };
  const onLayout = (event: LayoutChangeEvent) => {
    const first = measured.current === 0;
    measured.current = event.nativeEvent.layout.height;
    height.set(measured.current);
    if (!first || !visible) return;
    if (!reduceMotion) y.set(measured.current);
    enter({ overshootClamping: true });
  };

  // The responder is created once so a re-render cannot drop a drag. It only records the release; the
  // effect events below read the newest props and Reduce Motion.
  const [release, setRelease] = useState<{ closes: boolean; velocity: number } | null>(null);
  const [pan] = useState(() => {
    let start = 0;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => isSheetDrag(g.dx, g.dy),
      onPanResponderGrant: () => {
        start = y.get();
        // A plain set stops the running spring, so the first move starts from where the finger caught it.
        y.set(start);
      },
      onPanResponderMove: (_, g) => y.set(sheetDragOffset(start + g.dy)),
      onPanResponderRelease: (_, g) => setRelease({ closes: releaseClosesSheet(g.dy, g.vy), velocity: g.vy * 1000 }),
      onPanResponderTerminate: () => setRelease({ closes: false, velocity: 0 }),
    });
  });
  const settle = useEffectEvent(({ closes, velocity }: { closes: boolean; velocity: number }) => {
    if (visible && !closes) return enter({ velocity });
    leave(velocity);
    if (visible) onClose();
  });
  const returnIfRefused = useEffectEvent(() => {
    if (visible && leaving.current) enter();
  });
  useLayoutEffect(() => {
    if (!release) return;
    settle(release);
    const frame = requestAnimationFrame(() => returnIfRefused());
    return () => cancelAnimationFrame(frame);
  }, [release]);

  const followVisible = useEffectEvent(() => {
    if (!visible && !leaving.current) leave();
    // Opened again during the exit. The first open waits for onLayout.
    if (visible && leaving.current) enter();
  });
  const exited = useEffectEvent(onExited);
  useEffect(() => {
    followVisible();
    if (visible) return;
    // A cancelled animation never reports its end, and a Modal left up would swallow every touch, SOS included.
    const guard = setTimeout(() => exited(), durationSpatial.med);
    return () => clearTimeout(guard);
  }, [visible]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: shown.get() * Math.min(1, Math.max(0, 1 - y.get() / height.get())) }));
  const panelStyle = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: y.get() }] }));
  return { pan, onLayout, scrimStyle, panelStyle };
}

/** The scrim and the panel. It mounts on each open, so the motion always starts closed. */
function SheetContent({ visible, onClose, onExited, backdropLabel, maxHeight, keyboardAvoiding, style, title, footer, steps = false, children }: SheetContentProps) {
  const t = useTokens();
  const { fontScale } = useWindowDimensions();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  // A native tab nests its own SafeAreaProvider, whose inset counts the tab bar that the Modal covers.
  const insets = { bottom: sheetBottomInset(useSafeAreaInsets().bottom, initialWindowMetrics?.insets.bottom) };
  const { pan, onLayout, scrimStyle, panelStyle } = useSheetMotion({ visible, onClose, onExited, keyboardAvoiding });
  // The iOS keyboard covers the home indicator, so its inset would be an empty strip above the keys.
  // Android reports a keyboard height without the system bar, so the inset stays there.
  const [iosKeyboardUp, setIosKeyboardUp] = useState(false);
  useEffect(() => {
    if (!keyboardAvoiding || Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillShow', () => setIosKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setIosKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [keyboardAvoiding]);
  // A sheet on its way out takes no more taps, so a row cannot fire twice.
  const pointerEvents = visible ? 'auto' : 'none';

  const panel = (
    <Animated.View style={[styles.sheet, { paddingBottom: t.spacing[5] + insets.bottom }, iosKeyboardUp && { paddingBottom: t.spacing[5] }, steps && { height: STEPS_H * fontScale }, style, panelStyle]}>
      {/* First, so it paints behind: when the sheet grows it can keep its old place and would cover the last button. */}
      <View style={styles.apron} />
      <View style={styles.band} {...pan.panHandlers}>
        <AppPressable
          style={styles.grabberHit}
          onPress={onClose}
          hitSlop={t.spacing[2]}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={styles.grabber} />
        </AppPressable>
        {title ? (
          <View style={styles.title}>
            <HeldContent held={!visible}>{typeof title === 'string' ? <SheetTitle>{title}</SheetTitle> : title}</HeldContent>
          </View>
        ) : null}
        <View style={[styles.corner, !!title && styles.titledCorner]}>
          <AppPressable
            style={styles.close}
            onPress={onClose}
            borderless
            accessibilityRole="button"
            accessibilityLabel={backdropLabel}
          >
            <Ionicons name="close" size={t.iconSize.md} color={t.colors.text.secondary} />
          </AppPressable>
        </View>
      </View>
      <HeldContent held={!visible}>{children}</HeldContent>
      {footer ? (
        <View style={styles.footer}>
          <HeldContent held={!visible}>{footer}</HeldContent>
        </View>
      ) : null}
    </Animated.View>
  );
  const content = (
    <>
      <Animated.View style={[styles.backdrop, scrimStyle]} pointerEvents={pointerEvents}>
        {/* The X is the one named Close control; a second same-named scrim button doubles the TalkBack stops. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
      </Animated.View>
      {/* The keyboard glide stays on this outer view and the drag on the inner one, so the two never fight. */}
      <Animated.View
        style={{ maxHeight, width: '100%', maxWidth: 520, alignSelf: 'center' }}
        layout={reduceMotion ? undefined : keyboardGlide}
        onLayout={onLayout}
        pointerEvents={pointerEvents}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
      >
        {panel}
      </Animated.View>
    </>
  );
  return keyboardAvoiding ? (
    <KeyboardAvoidingRoot style={styles.root}>{content}</KeyboardAvoidingRoot>
  ) : (
    <View style={styles.root}>{content}</View>
  );
}

/**
 * Bottom sheet chrome shared by the crew sheets: a scrim, a sheet that springs
 * open, a top band with a grabber and an X, safe-area padding. Under Reduce
 * Motion the sheet fades in place.
 *
 * The band also drags the sheet closed. It uses the core PanResponder, because
 * the shell mounts this file at start and an installed build without the
 * react-native-gesture-handler module would crash there. The X is the only
 * control named `backdropLabel`; the grabber and the scrim are hidden from
 * screen readers (both still close on a sighted tap).
 */
export default function SheetShell({
  visible,
  onClose,
  backdropLabel,
  maxHeight = '90%',
  keyboardAvoiding = false,
  style,
  title,
  footer,
  steps,
  children,
}: SheetShellProps) {
  // animationType "none" removes the Modal the moment its `visible` flips, so it stays up until the
  // sheet has left. This is derived in render: one render with the Modal down would cut the exit.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const open = visible || mounted;
  return (
    <Modal
      visible={open}
      animationType="none"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {open ? (
        <SheetContent
          visible={visible}
          onClose={onClose}
          onExited={() => setMounted(false)}
          backdropLabel={backdropLabel}
          maxHeight={maxHeight}
          keyboardAvoiding={keyboardAvoiding}
          style={style}
          title={title}
          footer={footer}
          steps={steps}
        >
          {children}
        </SheetContent>
      ) : null}
      {visible ? <ModalToastHost /> : null}
      {visible ? <AskHost /> : null}
    </Modal>
  );
}

const useStyles = makeStyles((t) => ({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: t.colors.scrim,
  },
  sheet: {
    // Lets a long list scroll inside the outer view's maxHeight.
    flexShrink: 1,
    gap: t.spacing[3],
    padding: t.spacing[5],
    borderTopWidth: 1,
    borderColor: t.colors.border.edge,
    borderTopLeftRadius: t.radii.lg,
    borderTopRightRadius: t.radii.lg,
    backgroundColor: t.colors.bg.card,
  },
  // The sheet's ground below its own edge, so a spring or an upward pull never opens a gap there.
  apron: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    height: '100%',
    backgroundColor: t.colors.bg.card,
  },
  band: {
    minHeight: 44,
    // Fill the sheet's top padding edge to edge, so the content starts right under the band.
    marginTop: -t.spacing[5],
    marginHorizontal: -t.spacing[5],
    marginBottom: -t.spacing[3],
    // Keeps the X above the content that starts under the band, so its whole target takes touches.
    zIndex: 1,
  },
  grabberHit: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    minHeight: 44,
    paddingTop: t.spacing[2],
    paddingHorizontal: t.spacing[4],
  },
  grabber: {
    width: 36,
    height: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.muted,
  },
  // The first line of the title stands on the middle of the X.
  title: {
    minHeight: t.minTarget,
    paddingVertical: (t.minTarget - (typeStyle('display-sm').lineHeight ?? 0)) / 2,
    marginTop: TITLE_TOP,
    paddingLeft: t.spacing[5],
    paddingRight: t.minTarget + t.spacing[3],
  },
  footer: {
    marginTop: 'auto',
  },
  corner: {
    position: 'absolute',
    top: t.spacing[1],
    right: t.spacing[2],
  },
  titledCorner: {
    top: TITLE_TOP,
  },
  close: {
    width: t.minTarget,
    height: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
