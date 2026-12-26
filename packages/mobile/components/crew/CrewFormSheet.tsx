import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import { Keyboard, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useCrewStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import EndFade, { useScrollMore } from '../EndFade';
import LiveText from '../LiveText';
import SheetShell from '../SheetShell';

interface CrewFormSheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** The main button and its hint. They stay below the fields, above the keyboard. */
  footer: ReactNode;
  children: ReactNode;
}

/** The sheet of a crew create or edit form: title, store error, scrolling fields, pinned main button. */
export default function CrewFormSheet({ visible, title, onClose, footer, children }: CrewFormSheetProps) {
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  // The sheet covers the error line of the crew screen. A failed load has its own quiet row there.
  const error = useCrewStore((s) => (!s.errorFromAction && s.error === s.loadError ? null : s.error));

  // iOS does not scroll when the keyboard shrinks the sheet, so a low field would end up behind the footer.
  const bodyRef = useRef<ScrollViewInstance>(null);
  const { more, scrollProps } = useScrollMore(true);
  // A drag closes the keyboard, and the body then grows while iOS still counts it as visible.
  const closing = useRef(false);
  const revealField = () => {
    if (closing.current || !Keyboard.isVisible()) return;
    const field = TextInput.State.currentlyFocusedInput();
    const content = bodyRef.current?.getInnerViewRef();
    if (!field || !content) return;
    field.measureLayout(content, (_x, y) =>
      bodyRef.current?.scrollTo({ y: Math.max(0, y - t.spacing[10]), animated: !reduceMotion }),
    );
  };
  // The sheet can get its final height before or after this event, so the body's onLayout reveals too.
  const onKeyboardShown = useEffectEvent(revealField);
  useEffect(() => {
    if (!visible) return;
    closing.current = false;
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', () => {
        closing.current = false;
        onKeyboardShown();
      }),
      Keyboard.addListener('keyboardWillHide', () => {
        closing.current = true;
      }),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [visible]);

  return (
    <SheetShell
      visible={visible}
      onClose={onClose}
      backdropLabel="Close"
      keyboardAvoiding
      title={title}
      footer={
        footer ? (
          <View style={styles.footer}>
            <EndFade side="bottom" visible={more} color={t.colors.bg.card} />
            {footer}
          </View>
        ) : null
      }
    >
      {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
      <ScrollView
        ref={bodyRef}
        style={styles.body}
        contentContainerStyle={styles.fields}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        {...scrollProps}
        onLayout={(event) => {
          scrollProps.onLayout(event);
          revealField();
        }}
        // Bubbles up from the fields: Next moves the focus while the keyboard and this body stay as they are.
        onFocus={revealField}
      >
        {children}
      </ScrollView>
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  error: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.danger,
  },
  body: {
    flexGrow: 0,
    flexShrink: 1,
  },
  fields: {
    // The sheet starts its content right under the title, which can take several lines.
    paddingTop: t.spacing[2],
    gap: t.spacing[4],
  },
  footer: {
    gap: t.spacing[2],
    // Takes the sheet's gap inside, so the fade above it ends on the edge of the fields.
    marginTop: -t.spacing[3],
    paddingTop: t.spacing[3],
  },
}));
