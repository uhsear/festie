import type { ReactNode } from 'react';
import { View } from 'react-native';
import LiveText from './LiveText';
import Sign from './Sign';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

/**
 * An amber line inside a card or a question: a Discord setting did not load or save. Only the sign has the colour.
 * Its words are spoken when it comes.
 * shortcut: a stand-in for a flat `Notice`, use that part once both apps have it.
 */
export default function DiscordFailure({ text, action }: { text: string; action?: ReactNode }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Sign name="circle-alert" size={t.iconSize.md} color={t.colors.accent.amber} />
      <LiveText style={styles.words}>{text}</LiveText>
      {action}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // Wraps, so the action drops below a long line.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing[2], minHeight: 44 },
  words: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.primary, flexGrow: 1, flexShrink: 1, flexBasis: 160 },
}));
