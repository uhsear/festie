import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { Easing, LinearTransition } from 'react-native-reanimated';
import { durationSpatial, easing } from '@festie/shared/tokens';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

/**
 * `layout` prop for the panel inside the root: it slides to its new place when the Android padding below
 * changes in one step. iOS needs none, because KeyboardAvoidingView moves with the keyboard.
 */
export const keyboardGlide =
  Platform.OS === 'android'
    ? LinearTransition.duration(durationSpatial.fast).easing(Easing.bezier(...easing.out.bezier))
    : undefined;

/**
 * Full-screen root for a Modal shell that lifts its content above the keyboard.
 * behavior='height' does not lift content on Android 15+ edge-to-edge, so Android pads by the keyboard height.
 */
export default function KeyboardAvoidingRoot({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  const androidKeyboardInset = useKeyboardInset();
  return Platform.OS === 'ios' ? (
    <KeyboardAvoidingView style={style} behavior="padding">
      {children}
    </KeyboardAvoidingView>
  ) : (
    <View style={[style, { paddingBottom: androidKeyboardInset }]}>{children}</View>
  );
}
