import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles } from '../hooks/useTokens';
import { ModalToastHost } from './Toaster';
import KeyboardAvoidingRoot, { keyboardGlide } from './KeyboardAvoidingRoot';

/**
 * Shared shell for centered core-RN dialogs: fade <Modal>, scrim, a sibling
 * backdrop and the accessibilityViewIsModal card. The caller owns card sizing
 * and layout through `cardStyle`.
 */
interface DialogShellProps {
  visible: boolean;
  onClose: () => void;
  cardStyle: StyleProp<ViewStyle>;
  /** Lifts the card above the keyboard. On by default so any dialog with a TextInput stays reachable. */
  keyboardAvoiding?: boolean;
  /** Scrolls the children inside the card once they pass its height cap (large text, open keyboard). `cardStyle` should then carry no gap; put it in `contentStyle`. */
  scroll?: boolean;
  /** Layout (gap) for the scrolling content; only used with `scroll`. */
  contentStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export default function DialogShell({ visible, onClose, cardStyle, keyboardAvoiding = true, scroll = false, contentStyle, children }: DialogShellProps) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const body = (
    <View style={styles.center}>
      {/* A sibling backdrop avoids Pressable grouping the entire dialog into
          one screen-reader target. */}
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false} />
      <Animated.View
        style={[styles.cap, cardStyle]}
        layout={reduceMotion ? undefined : keyboardGlide}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
      >
        {scroll ? (
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={contentStyle}>
            {children}
          </ScrollView>
        ) : (
          children
        )}
      </Animated.View>
    </View>
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* The scrim stays outside the keyboard padding, so no undimmed band shows while the keyboard slides. */}
      <View style={styles.scrim}>
        {keyboardAvoiding ? <KeyboardAvoidingRoot style={styles.fill}>{body}</KeyboardAvoidingRoot> : body}
      </View>
      {visible ? <ModalToastHost /> : null}
    </Modal>
  );
}

const useStyles = makeStyles((t) => ({
  fill: {
    flex: 1,
  },
  // Default cap so a tall card never runs past the screen; a caller's cardStyle can override it.
  cap: {
    maxHeight: '90%',
  },
  scrim: {
    flex: 1,
    backgroundColor: t.colors.scrim,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: t.spacing[5],
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
}));
