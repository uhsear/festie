import type { ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { clashWords } from '@festie/shared/utils/facts';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { ClashSwatch } from './ClashHatch';
import PressableScale from './PressableScale';

interface ClashNoteProps {
  /** Length of the overlap. Without it the line says only "Clash". */
  minutes?: number | null;
  /** The set it overlaps with. */
  withName?: string;
  onPress?: () => void;
  /** Other words, for example a number of clashes. */
  children?: ReactNode;
}

/** Two picks overlap: three bars and the words, no box. */
export default function ClashNote({ minutes, withName, onPress, children }: ClashNoteProps) {
  const t = useTokens();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const line = (
    <View style={styles.row}>
      <View style={[styles.sign, { height: (styles.text.lineHeight ?? 18) * fontScale }]}>
        <ClashSwatch color={t.colors.clash.mark} size={t.iconSize.sm} />
      </View>
      <Text style={styles.text}>{children ?? clashWords(minutes, withName)}</Text>
    </View>
  );
  return onPress ? (
    <PressableScale onPress={onPress} accessibilityRole="button" style={styles.press}>
      {line}
    </PressableScale>
  ) : (
    line
  );
}

const useStyles = makeStyles((t) => ({
  press: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: t.minTarget,
  },
  row: {
    flexDirection: 'row',
    flexShrink: 1,
    gap: t.spacing[2],
  },
  sign: {
    justifyContent: 'center',
  },
  text: {
    ...typeStyle('label', 500, { brandFace: true }),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
}));
