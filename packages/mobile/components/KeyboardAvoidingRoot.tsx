import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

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
