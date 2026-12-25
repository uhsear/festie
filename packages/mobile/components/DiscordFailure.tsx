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
      <View style={styles.sign}>
        <Sign name="circle-alert" size={t.iconSize.md} color={t.colors.accent.amber} />
      </View>
      <View style={styles.words}>
        <LiveText style={styles.text}>{text}</LiveText>
      </View>
      {action}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // Wraps, so the action drops below a long line.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: t.spacing[2] },
  // Stands beside the first line, also when large text makes many lines.
  sign: { marginTop: (44 - t.iconSize.md) / 2 },
  words: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minHeight: 44, justifyContent: 'center', paddingVertical: t.spacing[1] },
  text: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.primary },
}));
