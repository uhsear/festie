import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import LiveText from './LiveText';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

/**
 * An amber line inside a card or a question: a Discord setting did not load or save. The sign has the colour, the words do not.
 * shortcut: a stand-in for a flat `Notice`, replace it when mobile has one
 */
export default function DiscordFailure({ text, children }: { text: string; children?: ReactNode }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Ionicons
        name="alert-circle-outline"
        size={t.iconSize.action}
        color={t.colors.accent.amber}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <LiveText style={styles.words}>{text}</LiveText>
      {children}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // Wraps, so a button drops below a long line.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing[2], minHeight: 44 },
  words: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.primary, flexGrow: 1, flexShrink: 1, flexBasis: 160 },
}));
