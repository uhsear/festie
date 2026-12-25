import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, typeStyle } from '../hooks/useTokens';
import { addHost, answer, useQuestion, type AskButton, type Question } from '../lib/ask';
import { YesNo } from './ActionRow';
import Button from './Button';
import { ModalToastHost } from './Toaster';
import KeyboardAvoidingRoot, { keyboardGlide } from './KeyboardAvoidingRoot';
import SheetTitle from './SheetTitle';

/**
 * Shared shell for centered core-RN dialogs: fade <Modal>, scrim, a sibling
 * backdrop and the accessibilityViewIsModal card. The shell owns the ground, the
 * corner, the line, the padding and the width of the card. `cardStyle` is for extras.
 */
interface DialogShellProps {
  visible: boolean;
  onClose: () => void;
  cardStyle?: StyleProp<ViewStyle>;
  /** Lifts the card above the keyboard. On by default so any dialog with a TextInput stays reachable. */
  keyboardAvoiding?: boolean;
  /** Scrolls the children inside the card once they pass its height cap (large text, open keyboard). `cardStyle` should then carry no gap; put it in `contentStyle`. */
  scroll?: boolean;
  /** Layout (gap) for the scrolling content; only used with `scroll`. */
  contentStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export default function DialogShell(props: DialogShellProps) {
  return <DialogWindow {...props} host={props.visible ? <AskHost /> : null} />;
}

/** The window without a host for questions, so that the question itself can use it. */
function DialogWindow({ visible, onClose, cardStyle, keyboardAvoiding = true, scroll = false, contentStyle, host, children }: DialogShellProps & { host?: ReactNode }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const body = (
    <View style={styles.center}>
      {/* A sibling backdrop avoids Pressable grouping the entire dialog into
          one screen-reader target. */}
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false} />
      <Animated.View
        style={[styles.cap, cardStyle, styles.card]}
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
      {host}
    </Modal>
  );
}

const BUTTON_VARIANT = { primary: 'primary', danger: 'danger', secondary: 'secondary', quiet: 'ghost' } as const;

function Answers({ buttons }: { buttons: AskButton[] }) {
  const styles = useStyles();
  const act = (b: AskButton) => ({ label: b.label, onPress: () => answer(b.onPress) });
  const [no, yes] = buttons;
  if (buttons.length === 2 && no && yes) return <YesNo no={act(no)} yes={act(yes)} danger={yes.kind === 'danger'} />;
  return (
    <View style={styles.column}>
      {buttons.map((b, i) => (
        <Button key={i} {...act(b)} variant={BUTTON_VARIANT[b.kind]} />
      ))}
    </View>
  );
}

/**
 * Draws the questions of `ask()`. The root and each open SheetShell or DialogShell mount one, because a Modal must be
 * inside the Modal it covers. The one that came last draws.
 */
export function AskHost() {
  const styles = useStyles();
  const [id] = useState(() => Symbol('ask host'));
  useEffect(() => addHost(id), [id]);
  const question = useQuestion(id);
  // The card keeps its words while it fades out.
  const [shown, setShown] = useState<Question | null>(question);
  if (question && question !== shown) setShown(question);
  if (!shown) return null;
  return (
    <DialogWindow
      visible={question !== null}
      onClose={() => {
        if (question?.onDismiss) answer(question.onDismiss);
      }}
      cardStyle={styles.question}
    >
      <ScrollView style={styles.words} contentContainerStyle={styles.wordsContent} bounces={false}>
        <SheetTitle>{shown.title}</SheetTitle>
        {shown.message ? <Text style={styles.message}>{shown.message}</Text> : null}
      </ScrollView>
      <Answers buttons={shown.buttons} />
    </DialogWindow>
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
  card: {
    width: '100%',
    maxWidth: 420,
    padding: t.spacing[5],
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    borderRadius: t.radii.lg,
    backgroundColor: t.colors.bg.card,
  },
  question: {
    gap: t.spacing[5],
  },
  words: {
    flexGrow: 0,
  },
  wordsContent: {
    gap: t.spacing[2],
  },
  message: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  column: {
    gap: t.spacing[2],
  },
  scrim: {
    flex: 1,
    backgroundColor: t.colors.scrim,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
}));
