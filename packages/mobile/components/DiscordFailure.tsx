import type { ReactNode } from 'react';
import LiveText from './LiveText';
import Notice from './Notice';
import Sign from './Sign';
import { makeStyles, typeStyle } from '../hooks/useTokens';

/** An amber notice inside a card or a question: a Discord setting did not load or save. Its words are spoken when it comes. */
export default function DiscordFailure({ text, action }: { text: string; action?: ReactNode }) {
  const styles = useStyles();
  return (
    <Notice flat tone="wait" sign={(size, color) => <Sign name="circle-alert" size={size} color={color} />} action={action}>
      <LiveText style={styles.words}>{text}</LiveText>
    </Notice>
  );
}

const useStyles = makeStyles((t) => ({
  words: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.primary },
}));
