import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import {
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { durationEffects, durationSpatial } from '@festie/shared/tokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, useTokens } from '../hooks/useTokens';
import { isSheetDrag, releaseClosesSheet, sheetBottomInset } from '../lib/sheetLayout';
import { ModalToastHost } from './Toaster';
import KeyboardAvoidingRoot from './KeyboardAvoidingRoot';
import AppPressable from './AppPressable';

interface SheetShellProps {
  visible: boolean;
  onClose: () => void;
  backdropLabel: string;
  maxHeight?: DimensionValue;
  keyboardAvoiding?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

type SheetPanelProps = Pick<SheetShellProps, 'onClose' | 'backdropLabel' | 'style' | 'children'>;

/** The sheet's ground, top band and content. It mounts on each open, so the drag offset always starts at 0. */
function SheetPanel({ onClose, backdropLabel, style, children }: SheetPanelProps) {
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  // A native tab nests its own SafeAreaProvider, whose inset counts the tab bar that the Modal covers.
  const insets = { bottom: sheetBottomInset(useSafeAreaInsets().bottom, initialWindowMetrics?.insets.bottom) };
  const offset = useSharedValue(0);
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));

  // The responder is created once so a re-render cannot drop a drag. It only records the release; the
  // effect events below read the newest onClose and Reduce Motion.
  const [release, setRelease] = useState<{ closes: boolean } | null>(null);
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => isSheetDrag(g.dx, g.dy),
      onPanResponderMove: (_, g) => offset.set(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => setRelease({ closes: releaseClosesSheet(g.dy, g.vy) }),
      onPanResponderTerminate: () => setRelease({ closes: false }),
    }),
  );
  const requestClose = useEffectEvent(onClose);
  const returnToTop = useEffectEvent(() =>
    offset.set(reduceMotion ? 0 : withTiming(0, { duration: durationSpatial.med })),
  );
  useEffect(() => {
    if (!release) return;
    if (release.closes) requestClose();
    // An accepted close unmounts the panel and cancels this, so the sheet returns only after a short
    // pull or when the parent refused to close.
    const frame = requestAnimationFrame(() => returnToTop());
    return () => cancelAnimationFrame(frame);
  }, [release]);

  return (
    <Animated.View style={[styles.sheet, { paddingBottom: t.spacing[5] + insets.bottom }, style, dragStyle]}>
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
      {children}
    </Animated.View>
  );
}

/**
 * Bottom sheet chrome shared by the crew sheets: a fading scrim, a sheet that
 * slides on the token durations, a top band with a grabber and an X, safe-area
 * padding. Everything is instant under Reduce Motion.
 *
 * The band also drags the sheet closed. It uses the core PanResponder, because
 * react-native-gesture-handler may need a native build. The X is the only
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
  children,
}: SheetShellProps) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  // animationType "none" removes the Modal the moment `visible` flips, which would cut the
  // exit animations. Keep it mounted for the exit, with the content already unmounted.
  const [exiting, setExiting] = useState(false);
  const wasVisible = useRef(visible);
  useEffect(() => {
    const closed = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (!closed || reduceMotion) return;
    setExiting(true);
    const timer = setTimeout(() => setExiting(false), durationSpatial.med);
    return () => clearTimeout(timer);
  }, [visible, reduceMotion]);

  const content = (
    <>
      <Animated.View
        style={styles.backdrop}
        entering={reduceMotion ? undefined : FadeIn.duration(durationEffects.med)}
        exiting={reduceMotion ? undefined : FadeOut.duration(durationEffects.med)}
      >
        {/* The X is the one named Close control; a second same-named scrim button doubles the TalkBack stops. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
      </Animated.View>
      {/* The slide stays on this outer view; the drag moves SheetPanel, so the two transforms never fight. */}
      <Animated.View
        style={{ maxHeight, width: '100%', maxWidth: 520, alignSelf: 'center' }}
        entering={reduceMotion ? undefined : SlideInDown.duration(durationSpatial.med)}
        exiting={reduceMotion ? undefined : SlideOutDown.duration(durationSpatial.med)}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
      >
        <SheetPanel onClose={onClose} backdropLabel={backdropLabel} style={style}>
          {children}
        </SheetPanel>
      </Animated.View>
    </>
  );
  return (
    <Modal
      visible={visible || exiting}
      animationType="none"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {visible ? (
        keyboardAvoiding ? (
          <KeyboardAvoidingRoot style={styles.root}>{content}</KeyboardAvoidingRoot>
        ) : (
          <View style={styles.root}>{content}</View>
        )
      ) : null}
      {visible ? <ModalToastHost /> : null}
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
    borderTopLeftRadius: t.radii.default,
    borderTopRightRadius: t.radii.default,
    backgroundColor: t.colors.bg.secondary,
  },
  band: {
    height: 44,
    // Fill the sheet's top padding edge to edge, so the content starts right under the band.
    marginTop: -t.spacing[5],
    marginHorizontal: -t.spacing[5],
    marginBottom: -t.spacing[3],
    // Keeps the X above the content that starts under the band, so its whole target takes touches.
    zIndex: 1,
  },
  grabberHit: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[4],
  },
  grabber: {
    width: t.spacing[8],
    height: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.muted,
  },
  close: {
    position: 'absolute',
    top: t.spacing[1],
    right: t.spacing[2],
    width: t.minTarget,
    height: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
