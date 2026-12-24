import { useEffect, useRef, type ReactNode } from 'react';
import { Keyboard, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useCrewStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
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
  const error = useCrewStore((s) => (s.error === s.loadError ? null : s.error));

  // iOS does not scroll when the keyboard shrinks the sheet, so a low field would end up behind the footer.
  const bodyRef = useRef<ScrollViewInstance>(null);
  const labelRoom = t.spacing[10];
  useEffect(() => {
    if (!visible) return;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      const field = TextInput.State.currentlyFocusedInput();
      const content = bodyRef.current?.getInnerViewRef();
      if (!field || !content) return;
      field.measureLayout(content, (_x, y) =>
        bodyRef.current?.scrollTo({ y: Math.max(0, y - labelRoom), animated: !reduceMotion }),
      );
    });
    return () => shown.remove();
  }, [visible, labelRoom, reduceMotion]);

  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel="Close" keyboardAvoiding>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
      <ScrollView ref={bodyRef} style={styles.body} contentContainerStyle={styles.fields} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  title: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  body: {
    flexGrow: 0,
    flexShrink: 1,
  },
  fields: {
    gap: t.spacing[3],
  },
  footer: {
    gap: t.spacing[2],
  },
}));
